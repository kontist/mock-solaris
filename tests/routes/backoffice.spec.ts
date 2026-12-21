import sinon from "sinon";
import { expect } from "chai";
import { mockReq, mockRes } from "sinon-express-mock";

import app from "../../src/app";
import * as db from "../../src/db";
import {
  createMaps,
  queueBookingRequestHandler,
  queueBusinessBookingRequestHandler,
  updatePersonHandler,
} from "../../src/routes/backoffice";
import * as webhooks from "../../src/helpers/webhooks";
import * as questionHelpers from "../../src/helpers/questionsAndAnswers";
import {
  CustomerVettingStatus,
  PersonWebhookEvent,
  RiskClarificationStatus,
} from "../../src/helpers/types";

describe("Backoffice", () => {
  describe("HTML views", () => {
    const render = (view: string, data: object) =>
      new Promise<string>((resolve, reject) => {
        app.render(view, data, (error, html) => {
          if (error) {
            reject(error);
          } else {
            resolve(html);
          }
        });
      });

    it("renders the persons list with escaped names and identification dates", async () => {
      const html = await render("persons", {
        persons: [
          {
            first_name: "<Mock>",
            identifications: { id: { createdAt: "2025-01-01" } },
          },
        ],
      });

      expect(html).to.include("<title>🌞 MockSolaris</title>");
      expect(html).to.include("&lt;Mock&gt;");
      expect(html).to.include("2025-01-01");
    });

    it("renders identifications on the person details page", async () => {
      const html = await render("person", {
        person: { email: "person@example.test" },
        identifications: { id: { reference: "mock-reference" } },
      });

      expect(html).to.include("mock-reference");
    });

    it("renders activation letters with their QR codes and actions", async () => {
      const html = await render("person", {
        person: { id: "person-1", email: "person@example.test" },
        activationLetters: [
          {
            id: "letter-1",
            code: "a".repeat(64),
            state: "live",
            usage_count: 0,
            max_usage_count: 5,
            created_at: "2026-12-21T10:00:00.000Z",
            expires_at: "2027-03-21T23:59:59.999Z",
            lastDeliveryEventType: null,
            qrSvg: '<svg data-test="qr"></svg>',
          },
        ],
        staticActivationCodes: [
          {
            code: "static_activation_code_valid_abcdefghijklmnopqrstuvwxyz123456789",
            result: "success",
            qrSvg: '<svg data-test="static"></svg>',
          },
        ],
      });

      expect(html).to.include("a".repeat(64));
      expect(html).to.include('<svg data-test="qr">');
      expect(html).to.include('<svg data-test="static">');
      expect(html).to.include("Order letter");
      expect(html).to.include("Mark dispatched");
      expect(html).to.include("Mark delivered");
      expect(html).to.include("Expire");
    });

    it("keeps the overdraft issue action disabled when interest is missing", async () => {
      const html = await render("person", {
        person: { id: "mock-person", account: {} },
      });

      expect(html).to.match(
        /issueInterestAccruedBooking\/mock-person">\s*0 €\s*<button[^>]+disabled/
      );
      expect(html).to.match(/<td>Limit<\/td>\s*<td>0 €<\/td>/);
      expect(html).to.match(/<option value="null"\s+selected/);
      expect(html).to.match(/<option value=""\s+selected[^>]*>\(not set\)/);
    });

    it("renders a card status, fallback PIN, and reservation details", async () => {
      const html = await render("cards", {
        cards: [{ card: { status: "ACTIVE" }, cardDetails: {} }],
        person: {
          account: {
            reservations: [
              {
                amount: { value: 125, currency: "EUR" },
                meta_info: JSON.stringify({
                  cards: { transaction_type: "PURCHASE" },
                }),
              },
            ],
          },
        },
      });

      expect(html).to.include('selected value="ACTIVE"');
      expect(html).to.include("NOT SET");
      expect(html).to.include("PURCHASE");
      expect(html).to.include("1.25 EUR");
    });

    it("renders the businesses list with a representative email", async () => {
      const email = "representative@example.test";
      const html = await render("businesses", {
        businesses: [{ meta: { email } }],
      });

      expect(html).to.include(email);
    });

    it("omits the add documents action when it is already enabled", async () => {
      const html = await render("business", {
        business: {
          identifications: [
            {
              id: "mock-identification",
              legal_identification_missing_information: ["FOUNDATION_DOCUMENT"],
            },
          ],
        },
      });

      expect(html).to.include("mock-identification");
      expect(html).not.to.include("Add documents");
    });
  });

  describe("createMaps", () => {
    let req: sinon.SinonSpy;
    let res: sinon.SinonSpy;
    const personId = "person_id";
    const accountId = "account_id";
    const deviceId = "device_id";
    const iban = "DE1234";
    const person = {
      id: personId,
      createdAt: "2020-01-01",
      account: {
        id: accountId,
        iban,
      },
    };
    const device = {
      id: deviceId,
      person_id: personId,
    };

    after(db.flushDb);
    before(async () => {
      await db.flushDb();
      await db.savePerson(person);
      await db.saveDevice(device);

      res = mockRes();
      req = mockReq({
        body: {
          devices: true,
          accounts: true,
          sortPersons: true,
        },
      });

      await createMaps(req, res);
    });

    it("should return HTTP 201", async () => {
      expect(res.status.args[0][0]).to.equal(201);
    });

    it("should set proper map values in redis", async () => {
      const devices = await db.getDevicesByPersonId(personId);
      expect(devices[0].id).to.equal(deviceId);
      const fetchedPersonById = await db.findPersonByAccount({ id: accountId });
      expect(fetchedPersonById.id).to.equal(personId);
      const fetchedPersonByIBAN = await db.findPersonByAccount({ iban });
      expect(fetchedPersonByIBAN.id).to.equal(personId);
    });
  });

  describe("queueBookingRequestHandler()", () => {
    before(async () => {
      await db.flushDb();
      await db.savePerson({
        id: "person_id",
        createdAt: "2020-01-01",
        account: {
          id: "account_id",
          iban: "iban",
        },
      });
    });
    it("Should return HTTP 201 when the input is valid, ", async () => {
      const req = mockReq({
        headers: { accept: "application/json" },
        params: {
          personId: "person_id",
        },
        body: {
          amount: 999999999,
          purpose: "purpose_9433",
          bookingType: "SEPA_CREDIT_TRANSFER",
          processed: true,
          iban: "DE17050536539501705053",
        },
      });
      const res = mockRes();
      await queueBookingRequestHandler(req, res);
      expect(res.status.args[0][0]).to.equal(201);
    });
  });

  describe("queueBusinessBookingRequestHandler()", () => {
    before(async () => {
      await db.flushDb();
      await db.saveBusiness({
        id: "business_id",
        createdAt: "2020-01-01",
        account: {
          id: "account_id",
          iban: "iban",
        },
      });
    });
    it("Should return HTTP 201 when the input is valid, ", async () => {
      const req = mockReq({
        headers: { accept: "application/json" },
        params: {
          businessId: "business_id",
        },
        body: {
          amount: 999999999,
          purpose: "purpose_9433",
          bookingType: "SEPA_CREDIT_TRANSFER",
          processed: true,
          iban: "DE17050536539501705053",
        },
      });
      const res = mockRes();
      await queueBusinessBookingRequestHandler(req, res);
      expect(res.status.args[0][0]).to.equal(201);
    });
  });

  describe("updatePersonHandler", () => {
    describe("question sets", () => {
      let sandbox: sinon.SinonSandbox;

      beforeEach(async () => {
        await db.flushDb();
        await db.savePerson({
          id: "personId",
          createdAt: "2020-01-01",
          account: {
            id: "accountId",
            iban: "iban",
          },
        });
        sandbox = sinon.createSandbox();
        sandbox.stub(db, "savePerson").resolves();
        sandbox.stub(db, "deleteMobileNumber").resolves();
        sandbox.stub(db, "saveQuestionSetIdToPersonId").resolves();
        sandbox.stub(webhooks, "triggerWebhook").resolves();
        sandbox.stub(questionHelpers, "createQuestionSet").resolves({
          id: "newQuestionSetId",
          questions: [],
        });
      });

      afterEach(async () => {
        sandbox.restore();
        await db.flushDb();
      });

      it("should create a question set if customer vetting status requires it", async () => {
        const req = mockReq({
          params: { id: "personId" },
          body: {
            customerVettingStatus: CustomerVettingStatus.INFORMATION_REQUESTED,
          },
        });
        const res = mockRes();

        await updatePersonHandler(req, res);

        expect(
          (questionHelpers.createQuestionSet as any).lastCall.args[0]
        ).to.eq("personId");
        expect((db.saveQuestionSetIdToPersonId as any).lastCall.args[0]).to.eq(
          "personId"
        );
        expect((db.saveQuestionSetIdToPersonId as any).lastCall.args[1]).to.eq(
          "newQuestionSetId"
        );
        expect((webhooks.triggerWebhook as any).callCount).to.equal(2);
        expect((webhooks.triggerWebhook as any).lastCall.args[0].type).to.equal(
          PersonWebhookEvent.QUESTIONS_REQUIRE_RESPONSE
        );
      });

      it("should create a question set if risk classification status requires it", async () => {
        const req = mockReq({
          params: { id: "personId" },
          body: {
            riskClassificationStatus:
              RiskClarificationStatus.INFORMATION_REQUESTED,
          },
        });
        const res = mockRes();

        await updatePersonHandler(req, res);

        expect(
          (questionHelpers.createQuestionSet as any).lastCall.args[0]
        ).to.eq("personId");
        expect((db.saveQuestionSetIdToPersonId as any).lastCall.args[0]).to.eq(
          "personId"
        );
        expect((db.saveQuestionSetIdToPersonId as any).lastCall.args[1]).to.eq(
          "newQuestionSetId"
        );
        expect((webhooks.triggerWebhook as any).callCount).to.equal(2);
        expect((webhooks.triggerWebhook as any).lastCall.args[0].type).to.equal(
          PersonWebhookEvent.QUESTIONS_REQUIRE_RESPONSE
        );
      });

      it("should create a question set if there is a completed question set", async () => {
        const person = await db.getPerson("personId");
        person.questionSet = {
          id: "questionSetId",
          questions: [
            {
              id: "questionId",
              answer: { answer: "Answer", ready_for_review: true },
            },
          ],
        };

        (db.savePerson as any).restore();
        await db.savePerson(person);

        const req = mockReq({
          params: { id: "personId" },
          body: {
            riskClassificationStatus:
              RiskClarificationStatus.INFORMATION_REQUESTED,
          },
        });
        const res = mockRes();

        await updatePersonHandler(req, res);

        expect(
          (questionHelpers.createQuestionSet as any).lastCall.args[0]
        ).to.eq("personId");
        expect((db.saveQuestionSetIdToPersonId as any).lastCall.args[0]).to.eq(
          "personId"
        );
        expect((db.saveQuestionSetIdToPersonId as any).lastCall.args[1]).to.eq(
          "newQuestionSetId"
        );
        expect((webhooks.triggerWebhook as any).callCount).to.equal(2);
        expect((webhooks.triggerWebhook as any).lastCall.args[0].type).to.equal(
          PersonWebhookEvent.QUESTIONS_REQUIRE_RESPONSE
        );
      });

      it("should not create a question set if there is a not completed question set", async () => {
        const person = await db.getPerson("personId");
        person.questionSet = {
          id: "questionSetId",
          questions: [
            {
              id: "questionId",
              answer: { answer: "Answer", ready_for_review: false },
            },
          ],
        };

        (db.savePerson as any).restore();
        await db.savePerson(person);

        const req = mockReq({
          params: { id: "personId" },
          body: {
            riskClassificationStatus:
              RiskClarificationStatus.INFORMATION_REQUESTED,
          },
        });
        const res = mockRes();

        await updatePersonHandler(req, res);

        expect((questionHelpers.createQuestionSet as any).callCount).to.eq(0);
        expect((db.saveQuestionSetIdToPersonId as any).callCount).to.eq(0);
        expect((db.saveQuestionSetIdToPersonId as any).callCount).to.eq(0);
        expect((webhooks.triggerWebhook as any).callCount).to.equal(1);
        expect((webhooks.triggerWebhook as any).lastCall.args[0].type).to.equal(
          PersonWebhookEvent.PERSON_CHANGED
        );
      });
    });
  });
});

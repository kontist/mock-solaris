import sinon from "sinon";
import { expect } from "chai";
import { mockReq, mockRes } from "sinon-express-mock";

import * as db from "../../src/db";
import { createPerson } from "../../src/routes/persons";
import * as changeRequestApi from "../../src/routes/changeRequest";
import * as cardHelpers from "../../src/helpers/cards";
import * as cardsApi from "../../src/routes/cards";
import { CardStatus, CardType, DeliveryMethod } from "../../src/helpers/types";
import { mockAccount, mockCard } from "../mockData";

describe("Cards", () => {
  describe("confirm card PIN change", () => {
    const deviceId = "device-id";
    let personId: string;
    let changeRequestId: string;

    beforeEach(async () => {
      await db.flushDb();
      const res = mockRes();
      await createPerson(
        { body: { account: { ...mockAccount, cards: [] } }, headers: {} },
        res
      );
      personId = res.send.args[0][0].id;

      const person = await db.getPerson(personId);
      const card = { ...mockCard.card, person_id: personId, business_id: null };
      await db.saveCardData({ ...mockCard, card }, person, false);
      await db.saveDevice({ id: deviceId, person_id: personId, verified: true });

      ({ id: changeRequestId } = await cardHelpers.changePIN(card, "1357"));
    });

    const authorize = (body: object) =>
      changeRequestApi.authorizeChangeRequest(
        mockReq({ params: { change_request_id: changeRequestId }, body }),
        mockRes()
      );

    const confirm = async (body: object) => {
      const res = mockRes();
      await changeRequestApi.confirmChangeRequest(
        mockReq({ params: { change_request_id: changeRequestId }, body }),
        res
      );
      return res;
    };

    it("saves the PIN for a device-signed request", async () => {
      await authorize({
        device_id: deviceId,
        delivery_method: DeliveryMethod.DEVICE_SIGNING,
      });

      const res = await confirm({ device_id: deviceId, signature: "sig" });

      expect(res.status.lastCall.args[0]).to.equal(202);
      const cardData = await db.getCardData(mockCard.card.id);
      expect(cardData.cardDetails.pin).to.equal("1357");
    });

    it("saves the PIN for an SMS TAN request", async () => {
      await authorize({
        person_id: personId,
        delivery_method: DeliveryMethod.MOBILE_NUMBER,
      });
      const { token: tan } = (await db.getPerson(personId)).changeRequest;

      const res = await confirm({ person_id: personId, tan });

      expect(res.status.lastCall.args[0]).to.equal(202);
      const cardData = await db.getCardData(mockCard.card.id);
      expect(cardData.cardDetails.pin).to.equal("1357");
    });
  });

  describe("createCardHandler", () => {
    let sandbox: sinon.SinonSandbox;
    let clock: sinon.SinonFakeTimers;
    let changeCardStatus: sinon.SinonStub;
    let personId: string;

    beforeEach(async () => {
      await db.flushDb();
      const res = mockRes();
      await createPerson(
        { body: { account: { ...mockAccount, cards: [] } }, headers: {} },
        res
      );
      personId = res.send.args[0][0].id;

      sandbox = sinon.createSandbox();
      clock = sandbox.useFakeTimers({ shouldAdvanceTime: true });
      sandbox.stub(cardHelpers, "validatePersonData").resolves([]);
      sandbox.stub(cardHelpers, "validateCardData").resolves([]);
      changeCardStatus = sandbox.stub(cardHelpers, "changeCardStatus").resolves();
    });

    afterEach(() => sandbox.restore());

    const createCard = (type: CardType) =>
      cardsApi.createCardHandler(
        mockReq({
          params: { person_id: personId, account_id: mockAccount.id },
          body: { type, line_1: "Jane Doe", reference: `ref-${type}` },
        }),
        mockRes()
      );

    it("activates a virtual card after a short delay", async () => {
      await createCard(CardType.VIRTUAL_VISA_FREELANCE_DEBIT);
      expect(changeCardStatus.called).to.be.false;

      await clock.tickAsync(cardsApi.VIRTUAL_CARD_ACTIVATION_DELAY_MS);

      expect(changeCardStatus.calledOnce).to.be.true;
      expect(changeCardStatus.firstCall.args[0]).to.deep.equal({
        personId,
        accountId: mockAccount.id,
      });
      expect(changeCardStatus.firstCall.args[2]).to.equal(CardStatus.ACTIVE);
    });

    it("leaves a physical card in processing", async () => {
      await createCard(CardType.VISA_BUSINESS_DEBIT);

      await clock.tickAsync(cardsApi.VIRTUAL_CARD_ACTIVATION_DELAY_MS);

      expect(changeCardStatus.called).to.be.false;
    });
  });

  after(db.flushDb);
});

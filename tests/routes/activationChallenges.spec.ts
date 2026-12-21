import sinon from "sinon";
import { expect } from "chai";

import * as db from "../../src/db";
import * as activationChallenges from "../../src/routes/activationChallenges";

const createBody = {
  person_id: "person-1",
  origin: "MOBILE_APP",
  purpose: "DEVICE_BINDING",
  delivery_method: "SNAILMAIL",
};

describe("Activation challenges", () => {
  let res;

  const isNotLaterThanNow = (timestamp: string) =>
    new Date(timestamp).getTime() <= Date.now();

  const create = async (query: object = { invalidate_existing_code: "true" }) =>
    activationChallenges.createActivationChallengeHandler(
      { query, body: createBody },
      res
    );

  const createAndGetId = async () => {
    await create();
    return res.send.lastCall.args[0].id;
  };

  beforeEach(async () => {
    await db.flushDb();
    await db.savePerson({ id: "person-1" } as any);
    res = {
      status: sinon.stub().callsFake(() => res),
      send: sinon.stub(),
      sendStatus: sinon.stub(),
    };
  });

  describe("createActivationChallengeHandler", () => {
    it("creates an activation challenge without returning the code", async () => {
      await activationChallenges.createActivationChallengeHandler(
        {
          query: { invalidate_existing_code: "true" },
          body: {
            person_id: "person-1",
            origin: "MOBILE_APP",
            purpose: "DEVICE_BINDING",
            delivery_method: "SNAILMAIL",
          },
        },
        res
      );

      const body = res.send.lastCall.args[0];
      expect(res.status.lastCall.args[0]).to.equal(201);
      expect(body.type).to.equal("activation");
      expect(body.usage_count).to.equal(0);
      expect(body.max_usage_count).to.equal(5);
      expect(body.expires_at).to.match(/T23:59:59\.999Z$/);
      expect(body).to.not.have.property("code");
    });

    it("returns 409 activation_code_already_exists without the flag", async () => {
      await create();
      await create({});

      const error = res.send.lastCall.args[0].errors[0];
      expect(res.status.lastCall.args[0]).to.equal(409);
      expect(error.code).to.equal("activation_code_already_exists");
      expect(error.error_code).to.equal("activation_code_already_exists");
    });

    it("invalidates the existing challenge with the flag", async () => {
      const firstId = await createAndGetId();
      await create();

      const first = await db.getActivationChallenge(firstId);
      expect(res.status.lastCall.args[0]).to.equal(201);
      expect(first.invalidated_at).to.be.a("string");
      expect(isNotLaterThanNow(first.expires_at)).to.equal(true);
    });

    it("returns 409 activation_code_in_transit while the letter is in transit", async () => {
      const firstId = await createAndGetId();
      await activationChallenges.addDeliveryEvent(firstId, {
        type: "DISPATCHED",
        timestamp: "2026-12-21T10:00:00.000Z",
      });

      await create();

      const error = res.send.lastCall.args[0].errors[0];
      expect(res.status.lastCall.args[0]).to.equal(409);
      expect(error.code).to.equal("activation_code_in_transit");
      expect(error.error_code).to.equal("activation_code_in_transit");

      await activationChallenges.addDeliveryEvent(firstId, {
        type: "DELIVERED",
        timestamp: "2026-12-22T10:00:00.000Z",
      });

      await create();

      expect(res.status.lastCall.args[0]).to.equal(201);
    });

    it("returns 404 not_found for an unknown person", async () => {
      await activationChallenges.createActivationChallengeHandler(
        {
          query: { invalidate_existing_code: "true" },
          body: { ...createBody, person_id: "unknown" },
        },
        res
      );

      expect(res.status.lastCall.args[0]).to.equal(404);
      expect(res.send.lastCall.args[0].errors[0].code).to.equal("not_found");
    });

    it("returns 400 validation_error for another purpose", async () => {
      await activationChallenges.createActivationChallengeHandler(
        {
          query: { invalidate_existing_code: "true" },
          body: { ...createBody, purpose: "LOGIN" },
        },
        res
      );

      expect(res.status.lastCall.args[0]).to.equal(400);
      expect(res.send.lastCall.args[0].errors[0].code).to.equal(
        "validation_error"
      );
    });
  });

  describe("listActivationChallenges", () => {
    it("lists the live challenge of the person without the code", async () => {
      await create();
      const secondId = await createAndGetId();

      await activationChallenges.listActivationChallenges(
        { query: { filter: { person_id: "person-1" } } },
        res
      );

      const body = res.send.lastCall.args[0];
      expect(res.status.lastCall.args[0]).to.equal(200);
      expect(body).to.have.length(1);
      expect(body[0].id).to.equal(secondId);
      expect(body[0]).to.not.have.property("code");
    });

    it("includes expired challenges, newest first, when asked", async () => {
      const firstId = await createAndGetId();
      const secondId = await createAndGetId();

      await activationChallenges.listActivationChallenges(
        {
          query: { filter: { person_id: "person-1", include_expired: "true" } },
        },
        res
      );

      const body = res.send.lastCall.args[0];
      expect(body.map(({ id }) => id)).to.deep.equal([secondId, firstId]);
    });

    it("returns an empty list for an unknown person", async () => {
      await activationChallenges.listActivationChallenges(
        { query: { filter: { person_id: "unknown" } } },
        res
      );

      expect(res.status.lastCall.args[0]).to.equal(200);
      expect(res.send.lastCall.args[0]).to.deep.equal([]);
    });

    it("returns 400 validation_error without a person filter", async () => {
      await activationChallenges.listActivationChallenges({ query: {} }, res);

      expect(res.status.lastCall.args[0]).to.equal(400);
      expect(res.send.lastCall.args[0].errors[0].code).to.equal(
        "validation_error"
      );
    });
  });

  describe("getActivationChallengeHandler", () => {
    it("returns the challenge without the code", async () => {
      const id = await createAndGetId();

      await activationChallenges.getActivationChallengeHandler(
        { params: { id } },
        res
      );

      const body = res.send.lastCall.args[0];
      expect(res.status.lastCall.args[0]).to.equal(200);
      expect(body.id).to.equal(id);
      expect(body).to.not.have.property("code");
    });

    it("returns 404 for an unknown id", async () => {
      await activationChallenges.getActivationChallengeHandler(
        { params: { id: "missing" } },
        res
      );

      expect(res.status.lastCall.args[0]).to.equal(404);
      expect(res.send.lastCall.args[0].errors[0].detail).to.equal(
        'activation challenge "missing" not found'
      );
    });
  });

  describe("deleteActivationChallengeHandler", () => {
    it("expires the challenge", async () => {
      const id = await createAndGetId();

      await activationChallenges.deleteActivationChallengeHandler(
        { params: { id } },
        res
      );

      const challenge = await db.getActivationChallenge(id);
      expect(res.sendStatus.lastCall.args[0]).to.equal(204);
      expect(isNotLaterThanNow(challenge.expires_at)).to.equal(true);
    });

    it("returns 404 for an unknown id", async () => {
      await activationChallenges.deleteActivationChallengeHandler(
        { params: { id: "missing" } },
        res
      );

      expect(res.status.lastCall.args[0]).to.equal(404);
    });
  });

  describe("delivery events", () => {
    it("adds a delivery event and returns the challenge without the code", async () => {
      const id = await createAndGetId();

      await activationChallenges.createDeliveryEventHandler(
        {
          params: { id },
          body: {
            type: "DISPATCHED",
            provider: "DEUTSCHE POST",
            timestamp: "2026-12-21T10:00:00.000Z",
          },
        },
        res
      );

      const body = res.send.lastCall.args[0];
      expect(res.status.lastCall.args[0]).to.equal(201);
      expect(body.id).to.equal(id);
      expect(body).to.not.have.property("code");
    });

    it("returns 400 for an unknown event type", async () => {
      const id = await createAndGetId();

      await activationChallenges.createDeliveryEventHandler(
        {
          params: { id },
          body: { type: "PRINTED", timestamp: "2026-12-21T10:00:00.000Z" },
        },
        res
      );

      expect(res.status.lastCall.args[0]).to.equal(400);
    });

    it("lists delivery events newest first", async () => {
      const id = await createAndGetId();
      await activationChallenges.addDeliveryEvent(id, {
        type: "DISPATCHED",
        timestamp: "2026-12-21T10:00:00.000Z",
      });
      await activationChallenges.addDeliveryEvent(id, {
        type: "DELIVERED",
        timestamp: "2026-12-22T10:00:00.000Z",
      });

      await activationChallenges.listDeliveryEvents({ params: { id } }, res);

      const body = res.send.lastCall.args[0];
      expect(res.status.lastCall.args[0]).to.equal(200);
      expect(body.map(({ type }) => type)).to.deep.equal([
        "DELIVERED",
        "DISPATCHED",
      ]);
    });
  });
});

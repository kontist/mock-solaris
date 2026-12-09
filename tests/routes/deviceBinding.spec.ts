import sinon from "sinon";
import { expect } from "chai";

import * as db from "../../src/db";
import * as deviceBinding from "../../src/routes/deviceBinding";

describe("Device Binding", () => {
  let res;
  const addDeviceKeyReq = {
    params: {
      id: "device-id",
    },
    body: {
      key: "key",
      key_type: "ecdsa-p256",
      key_purpose: "restricted",
      device_signature: {
        signature_key_purpose: "restricted",
        signature: "signature",
      },
    },
  };

  beforeEach(async () => {
    await db.flushDb();
    res = {
      status: sinon.stub().callsFake(() => res),
      send: sinon.stub(),
    };
  });

  describe("addDeviceKey", () => {
    const req = addDeviceKeyReq;

    it("should return 404 if device is not found", async () => {
      await deviceBinding.addDeviceKey(req, res);

      expect(res.status.firstCall.args[0]).to.equal(404);
    });

    it("should return 404 if device is not verified", async () => {
      await db.saveDevice({
        id: "device-id",
        person_id: "person-id",
        name: "device-name",
      });

      await deviceBinding.addDeviceKey(req, res);

      expect(res.status.firstCall.args[0]).to.equal(404);
    });

    it("should return 201 if device is found and verified", async () => {
      await db.saveDevice({
        id: "device-id",
        person_id: "person-id",
        name: "device-name",
        verified: true,
      });

      await deviceBinding.addDeviceKey(req, res);

      expect(res.status.firstCall.args[0]).to.equal(201);
    });
  });

  describe("listDeviceKeys", () => {
    const req = {
      params: {
        id: "device-id",
      },
    };

    it("should return 404 if device is not found", async () => {
      await deviceBinding.listDeviceKeys(req, res);

      expect(res.status.firstCall.args[0]).to.equal(404);
    });

    it("should return 404 if device is not verified", async () => {
      await db.saveDevice({
        id: "device-id",
        person_id: "person-id",
        name: "device-name",
      });

      await deviceBinding.listDeviceKeys(req, res);

      expect(res.status.firstCall.args[0]).to.equal(404);
    });

    it("should return 200 if device is found and verified", async () => {
      await db.saveDevice({
        id: "device-id",
        person_id: "person-id",
        name: "device-name",
        verified: true,
      });

      await deviceBinding.addDeviceKey(addDeviceKeyReq, res);
      await deviceBinding.listDeviceKeys(req, res);

      expect(res.status.lastCall.args[0]).to.equal(200);
      expect(res.send.lastCall.args[0].length).to.eq(2);
    });
  });

  describe("getDevices", () => {
    const req = {
      query: {
        person_id: "person-id",
      },
    };

    it("should return 404 if person is not found", async () => {
      await deviceBinding.getDevices(req, res);

      expect(res.status.firstCall.args[0]).to.equal(404);
    });

    it("should return 200 and list of verified devices if person is found", async () => {
      await db.savePerson({
        id: "person-id",
        name: "person-name",
      });

      await db.saveDevice({
        id: "device-id",
        person_id: "person-id",
        name: "device-name",
      });

      await deviceBinding.getDevices(req, res);

      expect(res.status.lastCall.args[0]).to.equal(200);
      expect(res.send.lastCall.args[0].length).to.equal(0);

      await db.saveDevice({
        id: "device-id",
        person_id: "person-id",
        name: "device-name",
        verified: true,
      });

      await deviceBinding.getDevices(req, res);

      expect(res.status.lastCall.args[0]).to.equal(200);
      expect(res.send.lastCall.args[0].length).to.equal(1);
    });
  });

  describe("deleteDevice", () => {
    it("should return 404 if device is not found", async () => {
      const req = {
        params: {
          id: "device-id",
        },
      };

      await deviceBinding.deleteDevice(req, res);

      expect(res.status.firstCall.args[0]).to.equal(404);
    });

    it("should return 204 if device is found", async () => {
      const req = {
        params: {
          id: "device-id",
        },
      };

      await db.saveDevice({
        id: "device-id",
        person_id: "person-id",
        name: "device-name",
      });

      await deviceBinding.deleteDevice(req, res);

      expect(res.status.firstCall.args[0]).to.equal(204);
    });
  });
  describe("activation code binding", () => {
    const personId = "person-1";
    let activationRes;

    beforeEach(async () => {
      await db.savePerson({ id: personId } as any);
      activationRes = {
        status: sinon.stub().callsFake(() => activationRes),
        send: sinon.stub(),
        sendStatus: sinon.stub(),
      };
    });

    const createActivation = async () => {
      await deviceBinding.createActivationChallenge(
        {
          body: { person_id: personId, purpose: "DEVICE_BINDING" },
          query: { invalidate_existing_code: "true" },
        },
        activationRes
      );
      return activationRes.send.lastCall.args[0];
    };

    const createDevice = async () => {
      await deviceBinding.createDevice(
        {
          body: {
            person_id: personId,
            key_type: "ecdsa-p256",
            name: "iPhone",
            key: "04abc",
            challenge_type: "activation_code",
          },
        },
        activationRes
      );
      return activationRes.send.lastCall.args[0];
    };

    it("creates an activation challenge with a code", async () => {
      const challenge = await createActivation();

      expect(activationRes.status.lastCall.args[0]).to.equal(201);
      expect(challenge.id).to.be.a("string");
      expect(challenge.code).to.be.a("string");
    });

    it("binds a device without a mobile number when the code is valid", async () => {
      await createActivation();
      const device = await createDevice();

      await deviceBinding.verifyDevice(
        { params: { id: device.challenge.id }, body: { signature: "sig" } },
        activationRes
      );

      expect(activationRes.sendStatus.lastCall.args[0]).to.equal(204);
      expect((await db.getDevice(device.id)).verified).to.equal(true);
    });

    it("rejects binding when there is no active activation code", async () => {
      const device = await createDevice();

      await deviceBinding.verifyDevice(
        { params: { id: device.challenge.id }, body: { signature: "sig" } },
        activationRes
      );

      expect(activationRes.status.lastCall.args[0]).to.equal(400);
      expect(activationRes.send.lastCall.args[0].errors[0].code).to.equal(
        "activation_code_expired"
      );
    });

    it("rejects binding after the usage limit is reached", async () => {
      await createActivation();

      for (let i = 0; i < 5; i++) {
        const device = await createDevice();
        await deviceBinding.verifyDevice(
          { params: { id: device.challenge.id }, body: { signature: "sig" } },
          activationRes
        );
      }
      const extraDevice = await createDevice();
      await deviceBinding.verifyDevice(
        {
          params: { id: extraDevice.challenge.id },
          body: { signature: "sig" },
        },
        activationRes
      );

      expect(activationRes.send.lastCall.args[0].errors[0].code).to.equal(
        "activation_code_usage_limit_reached"
      );
    });

    it("records delivery events", async () => {
      const challenge = await createActivation();

      await deviceBinding.createActivationChallengeDeliveryEvent(
        { params: { id: challenge.id }, body: { type: "DISPATCHED" } },
        activationRes
      );

      expect(activationRes.status.lastCall.args[0]).to.equal(201);
    });
  });
});

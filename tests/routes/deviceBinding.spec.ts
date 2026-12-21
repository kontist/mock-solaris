import sinon from "sinon";
import { expect } from "chai";

import * as db from "../../src/db";
import * as deviceBinding from "../../src/routes/deviceBinding";
import { createActivationChallenge } from "../../src/routes/activationChallenges";
import { createActivationKeyPair } from "../activationCodeKeys";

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
    let keyHex: string;
    let sign: (message: string) => string;

    const createQrDevice = async () => {
      await deviceBinding.createDevice(
        {
          body: {
            person_id: "person-qr",
            key_type: "ecdsa-p256",
            key: keyHex,
            name: "iPhone",
            challenge_type: "activation_code",
          },
        },
        res
      );
      return res.send.lastCall.args[0];
    };

    const orderCode = () =>
      createActivationChallenge({
        personId: "person-qr",
        origin: "MOBILE_APP",
        invalidateExistingCode: true,
      });

    const verify = (deviceId: string, signature: string) =>
      deviceBinding.verifyDevice(
        { params: { id: deviceId }, body: { signature } },
        res
      );

    const expectError = (status: number, code: string) => {
      expect(res.status.lastCall.args[0]).to.equal(status);
      expect(res.send.lastCall.args[0].errors[0].code).to.equal(code);
    };

    beforeEach(async () => {
      await db.savePerson({ id: "person-qr" } as any);
      await db.saveMobileNumber("person-qr", {
        id: "mobile-1",
        number: "+15550101",
        verified: true,
      });
      ({ keyHex, sign } = createActivationKeyPair());
      res = {
        status: sinon.stub().callsFake(() => res),
        send: sinon.stub(),
        sendStatus: sinon.stub(),
      };
    });

    it("rejects an unsupported challenge_type", async () => {
      await deviceBinding.createDevice(
        {
          body: {
            person_id: "person-qr",
            key_type: "ecdsa-p256",
            key: keyHex,
            name: "iPhone",
            challenge_type: "fax",
          },
        },
        res
      );

      expectError(400, "validation_error");
    });

    it("binds a device that signed the ordered code", async () => {
      const challenge = await orderCode();
      const { id } = await createQrDevice();

      await verify(id, sign(challenge.code));

      expect(res.sendStatus.lastCall.args[0]).to.equal(204);
      expect((await db.getDevice(id)).verified).to.equal(true);
      expect(
        (await db.getActivationChallenge(challenge.id)).usage_count
      ).to.equal(1);
    });

    it("stops binding devices after five uses of the same code", async () => {
      const challenge = await orderCode();

      for (let attempt = 1; attempt <= 6; attempt++) {
        const { id } = await createQrDevice();
        await verify(id, sign(challenge.code));
      }

      expect(res.sendStatus.callCount).to.equal(5);
      expectError(400, "activation_code_usage_limit_reached");
      expect(
        (await db.getActivationChallenge(challenge.id)).usage_count
      ).to.equal(5);
    });

    it("rejects an expired code", async () => {
      const challenge = await orderCode();
      await db.saveActivationChallenge({
        ...challenge,
        expires_at: "2026-01-01T00:00:00.000Z",
      });
      const { id } = await createQrDevice();

      await verify(id, sign(challenge.code));

      expectError(400, "activation_code_expired");
    });

    it("rejects a code replaced by a newer letter", async () => {
      const first = await orderCode();
      await orderCode();
      const { id } = await createQrDevice();

      await verify(id, sign(first.code));

      expectError(400, "activation_code_expired");
    });

    it("binds with the static valid code", async () => {
      const { id } = await createQrDevice();

      await verify(
        id,
        sign("static_activation_code_valid_abcdefghijklmnopqrstuvwxyz123456789")
      );

      expect(res.sendStatus.lastCall.args[0]).to.equal(204);
    });

    it("rejects the static expired code", async () => {
      const { id } = await createQrDevice();

      await verify(
        id,
        sign("static_activation_code_expired_abcdefghijklmnopqrstuvwxyz1234567")
      );

      expectError(400, "activation_code_expired");
    });

    it("rejects the static usage limit code", async () => {
      const { id } = await createQrDevice();

      await verify(
        id,
        sign("static_activation_code_usage_limit_exceeded_abcdefghijklmnopqrst")
      );

      expectError(400, "activation_code_usage_limit_reached");
    });

    it("rejects a signature over another code", async () => {
      await orderCode();
      const { id } = await createQrDevice();

      await verify(id, sign("some-other-code"));

      expectError(400, "invalid_signature");
    });

    it("rejects a malformed signature", async () => {
      await orderCode();
      const { id } = await createQrDevice();

      await verify(id, "zz");

      expectError(400, "invalid_signature");
    });

    it("returns 404 when the device is already verified", async () => {
      const challenge = await orderCode();
      const { id } = await createQrDevice();
      await verify(id, sign(challenge.code));

      await verify(id, sign(challenge.code));

      expectError(404, "not_found");
    });

    it("keeps accepting any signature for SMS devices", async () => {
      await deviceBinding.createDevice(
        {
          body: {
            person_id: "person-qr",
            key_type: "ecdsa-p256",
            key: keyHex,
            name: "iPhone",
          },
        },
        res
      );
      const { id } = res.send.lastCall.args[0];

      await verify(id, "anything");

      expect(res.sendStatus.lastCall.args[0]).to.equal(204);
    });
  });
});

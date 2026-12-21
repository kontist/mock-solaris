import { expect } from "chai";

import { createActivationKeyPair } from "../activationCodeKeys";
import {
  generateActivationCode,
  verifyActivationCodeSignature,
} from "../../src/helpers/activationCode";

const VALID_CODE =
  "static_activation_code_valid_abcdefghijklmnopqrstuvwxyz123456789";

describe("verifyActivationCodeSignature", () => {
  it("accepts a signature over the code", () => {
    const { keyHex, sign } = createActivationKeyPair();

    expect(
      verifyActivationCodeSignature(keyHex, VALID_CODE, sign(VALID_CODE))
    ).to.equal(true);
  });

  it("rejects a signature over another message", () => {
    const { keyHex, sign } = createActivationKeyPair();

    expect(
      verifyActivationCodeSignature(keyHex, VALID_CODE, sign(VALID_CODE + "x"))
    ).to.equal(false);
  });

  it("accepts an uppercase hex signature", () => {
    const { keyHex, sign } = createActivationKeyPair();

    expect(
      verifyActivationCodeSignature(
        keyHex,
        VALID_CODE,
        sign(VALID_CODE).toUpperCase()
      )
    ).to.equal(true);
  });

  it("rejects a malformed key", () => {
    const { sign } = createActivationKeyPair();

    expect(
      verifyActivationCodeSignature("04zz", VALID_CODE, sign(VALID_CODE))
    ).to.equal(false);
  });

  it("rejects a signature that is not hex", () => {
    const { keyHex } = createActivationKeyPair();

    expect(
      verifyActivationCodeSignature(keyHex, VALID_CODE, "nothex")
    ).to.equal(false);
  });
});

describe("generateActivationCode", () => {
  it("returns 64 lowercase hex characters, different on each call", () => {
    const first = generateActivationCode();
    const second = generateActivationCode();

    expect(first).to.match(/^[0-9a-f]{64}$/);
    expect(second).to.match(/^[0-9a-f]{64}$/);
    expect(first).to.not.equal(second);
  });
});

import crypto from "crypto";

const SPKI_P256_PREFIX_LENGTH = 26;

export const createActivationKeyPair = (): {
  keyHex: string;
  sign: (message: string) => string;
} => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync("ec", {
    namedCurve: "P-256",
  });

  const keyHex = publicKey
    .export({ format: "der", type: "spki" })
    .subarray(SPKI_P256_PREFIX_LENGTH)
    .toString("hex");

  const sign = (message: string) =>
    crypto
      .sign("sha256", Buffer.from(message, "utf8"), {
        key: privateKey,
        dsaEncoding: "der",
      })
      .toString("hex");

  return { keyHex, sign };
};

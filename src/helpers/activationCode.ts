import { createPublicKey, randomBytes, verify } from "crypto";
import QRCode from "qrcode";

import { ActivationDeliveryEventType } from "./types";

export const ACTIVATION_CODE_MAX_USAGE_COUNT = 5;
export const ACTIVATION_CODE_VALIDITY_MONTHS = 3;

export const ACTIVATION_DELIVERY_EVENT_TYPES: ActivationDeliveryEventType[] = [
  "DISPATCHED",
  "IN_TRANSIT",
  "DELIVERED",
  "UNDELIVERED",
  "LOST",
  "RETURNED",
  "SENT",
  "BOUNCED",
];

export const IN_TRANSIT_DELIVERY_EVENT_TYPES: ActivationDeliveryEventType[] = [
  "DISPATCHED",
  "IN_TRANSIT",
  "SENT",
];

export type StaticActivationCodeResult =
  | "success"
  | "activation_code_expired"
  | "activation_code_usage_limit_reached";

export const STATIC_ACTIVATION_CODES: Record<
  string,
  StaticActivationCodeResult
> = {
  static_activation_code_valid_abcdefghijklmnopqrstuvwxyz123456789: "success",
  static_activation_code_expired_abcdefghijklmnopqrstuvwxyz1234567:
    "activation_code_expired",
  static_activation_code_usage_limit_exceeded_abcdefghijklmnopqrst:
    "activation_code_usage_limit_reached",
};

const SPKI_P256_PREFIX = Buffer.from(
  "3059301306072a8648ce3d020106082a8648ce3d030107034200",
  "hex"
);

export const generateActivationCode = (): string =>
  randomBytes(32).toString("hex");

export const verifyActivationCodeSignature = (
  keyHex: string,
  code: string,
  signatureHex: string
): boolean => {
  try {
    const key = createPublicKey({
      key: Buffer.concat([SPKI_P256_PREFIX, Buffer.from(keyHex, "hex")]),
      format: "der",
      type: "spki",
    });

    return verify(
      "sha256",
      Buffer.from(code, "utf8"),
      { key, dsaEncoding: "der" },
      Buffer.from(signatureHex, "hex")
    );
  } catch {
    return false;
  }
};

export const toQrCodeSvg = (code: string): Promise<string> =>
  QRCode.toString(code, { type: "svg" });

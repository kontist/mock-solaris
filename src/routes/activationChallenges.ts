import _ from "lodash";
import moment from "moment";

import {
  addActivationChallengeIdToPerson,
  getActivationChallenge,
  getActivationChallengesByPersonId,
  getPerson,
  saveActivationChallenge,
  saveDevice,
} from "../db";
import generateID from "../helpers/id";
import {
  ACTIVATION_CODE_MAX_USAGE_COUNT,
  ACTIVATION_CODE_VALIDITY_MONTHS,
  ACTIVATION_DELIVERY_EVENT_TYPES,
  IN_TRANSIT_DELIVERY_EVENT_TYPES,
  STATIC_ACTIVATION_CODES,
  StaticActivationCodeResult,
  generateActivationCode,
  toQrCodeSvg,
  verifyActivationCodeSignature,
} from "../helpers/activationCode";
import { ActivationChallenge, ActivationDeliveryEvent } from "../helpers/types";

type ActivationChallengeConflictCode =
  | "activation_code_already_exists"
  | "activation_code_in_transit";

export const solarisError = (
  status: number,
  code: string,
  title: string,
  detail: string
) => ({
  errors: [{ id: generateID(), status, code, title, detail, error_code: code }],
});

export class ActivationChallengeConflictError extends Error {
  public code: ActivationChallengeConflictCode;

  constructor(code: ActivationChallengeConflictCode) {
    super(code);
    this.code = code;
  }
}

export const toSolarisActivationChallenge = (challenge: ActivationChallenge) =>
  _.omit(challenge, ["code", "invalidated_at", "delivery_events"]);

const isExpired = (challenge: ActivationChallenge) =>
  new Date(challenge.expires_at).getTime() <= Date.now();

const isInTransit = (challenge: ActivationChallenge) =>
  IN_TRANSIT_DELIVERY_EVENT_TYPES.includes(challenge.delivery_events[0]?.type);

const isTrueFlag = (value: unknown) => String(value) === "true";

export const getCurrentActivationChallenge = async (
  personId: string
): Promise<ActivationChallenge | null> => {
  const challenges = await getActivationChallengesByPersonId(personId);

  return (
    challenges.find((challenge) => challenge.invalidated_at === null) ?? null
  );
};

export const createActivationChallenge = async ({
  personId,
  origin,
  invalidateExistingCode,
}: {
  personId: string;
  origin: string;
  invalidateExistingCode: boolean;
}): Promise<ActivationChallenge> => {
  const current = await getCurrentActivationChallenge(personId);

  if (current && !isExpired(current)) {
    if (isInTransit(current)) {
      throw new ActivationChallengeConflictError("activation_code_in_transit");
    }

    if (!invalidateExistingCode) {
      throw new ActivationChallengeConflictError(
        "activation_code_already_exists"
      );
    }

    const now = new Date().toISOString();
    await saveActivationChallenge({
      ...current,
      invalidated_at: now,
      expires_at: now,
    });
  }

  const challenge: ActivationChallenge = {
    id: generateID(),
    type: "activation",
    person_id: personId,
    origin,
    purpose: "DEVICE_BINDING",
    delivery_method: "SNAILMAIL",
    code: generateActivationCode(),
    created_at: new Date().toISOString(),
    expires_at: moment
      .utc()
      .add(ACTIVATION_CODE_VALIDITY_MONTHS, "months")
      .endOf("day")
      .toISOString(),
    usage_count: 0,
    max_usage_count: ACTIVATION_CODE_MAX_USAGE_COUNT,
    invalidated_at: null,
    delivery_events: [],
  };

  await saveActivationChallenge(challenge);
  await addActivationChallengeIdToPerson(personId, challenge.id);

  return challenge;
};

export const expireActivationChallenge = async (
  id: string
): Promise<ActivationChallenge | null> => {
  const challenge = await getActivationChallenge(id);

  if (!challenge) {
    return null;
  }

  const expired = { ...challenge, expires_at: new Date().toISOString() };
  await saveActivationChallenge(expired);

  return expired;
};

export const addDeliveryEvent = async (
  id: string,
  event: Omit<ActivationDeliveryEvent, "id">
): Promise<ActivationChallenge | null> => {
  const challenge = await getActivationChallenge(id);

  if (!challenge) {
    return null;
  }

  const updated = {
    ...challenge,
    delivery_events: [
      { id: generateID(), ...event },
      ...challenge.delivery_events,
    ],
  };
  await saveActivationChallenge(updated);

  return updated;
};

const sendValidationError = (res, field: string, detail: string) =>
  res.status(400).send({
    errors: solarisError(
      400,
      "validation_error",
      "Validation Error",
      detail
    ).errors.map((error) => ({ ...error, source: { field, message: detail } })),
  });

export const sendActivationChallengeNotFound = (res, id: string) =>
  res
    .status(404)
    .send(
      solarisError(
        404,
        "not_found",
        "Not Found",
        `activation challenge "${id}" not found`
      )
    );

export const createActivationChallengeHandler = async (req, res) => {
  const {
    person_id: personId,
    origin,
    purpose,
    delivery_method: deliveryMethod,
  } = req.body;

  const person = await getPerson(personId);

  if (!person) {
    return res
      .status(404)
      .send(
        solarisError(
          404,
          "not_found",
          "Not Found",
          `person "${personId}" not found`
        )
      );
  }

  if (purpose !== "DEVICE_BINDING") {
    return sendValidationError(
      res,
      "purpose",
      `purpose "${purpose}" is not supported`
    );
  }

  if (deliveryMethod !== "SNAILMAIL") {
    return sendValidationError(
      res,
      "delivery_method",
      `delivery_method "${deliveryMethod}" is not supported`
    );
  }

  const invalidateExistingCode = isTrueFlag(
    req.query?.invalidate_existing_code ?? req.body.invalidate_existing_code
  );

  try {
    const challenge = await createActivationChallenge({
      personId,
      origin,
      invalidateExistingCode,
    });

    return res.status(201).send(toSolarisActivationChallenge(challenge));
  } catch (error) {
    if (error instanceof ActivationChallengeConflictError) {
      return res
        .status(409)
        .send(solarisError(409, error.code, "Conflict", error.code));
    }

    throw error;
  }
};

export const listActivationChallenges = async (req, res) => {
  const filter = req.query?.filter;

  if (!filter?.person_id) {
    return sendValidationError(
      res,
      "filter[person_id]",
      "filter[person_id] is required"
    );
  }

  const challenges = await getActivationChallengesByPersonId(filter.person_id);
  const visible = isTrueFlag(filter.include_expired)
    ? challenges
    : challenges.filter((challenge) => !isExpired(challenge));

  return res.status(200).send(visible.map(toSolarisActivationChallenge));
};

export const getActivationChallengeHandler = async (req, res) => {
  const { id } = req.params;
  const challenge = await getActivationChallenge(id);

  if (!challenge) {
    return sendActivationChallengeNotFound(res, id);
  }

  return res.status(200).send(toSolarisActivationChallenge(challenge));
};

export const deleteActivationChallengeHandler = async (req, res) => {
  const { id } = req.params;
  const challenge = await expireActivationChallenge(id);

  if (!challenge) {
    return sendActivationChallengeNotFound(res, id);
  }

  return res.sendStatus(204);
};

export const createDeliveryEventHandler = async (req, res) => {
  const { id } = req.params;
  const {
    type,
    provider,
    timestamp,
    additional_details: additionalDetails,
  } = req.body;

  if (!ACTIVATION_DELIVERY_EVENT_TYPES.includes(type)) {
    return sendValidationError(res, "type", `type "${type}" is not supported`);
  }

  if (!timestamp) {
    return sendValidationError(res, "timestamp", "timestamp is required");
  }

  const challenge = await addDeliveryEvent(id, {
    type,
    provider,
    timestamp,
    additional_details: additionalDetails,
  });

  if (!challenge) {
    return sendActivationChallengeNotFound(res, id);
  }

  return res.status(201).send(toSolarisActivationChallenge(challenge));
};

export const listDeliveryEvents = async (req, res) => {
  const { id } = req.params;
  const challenge = await getActivationChallenge(id);

  if (!challenge) {
    return sendActivationChallengeNotFound(res, id);
  }

  return res.status(200).send(challenge.delivery_events);
};

type SignedActivationCode =
  | { kind: "current"; challenge: ActivationChallenge }
  | { kind: "replaced"; challenge: ActivationChallenge }
  | { kind: "static"; result: StaticActivationCodeResult };

export const findSignedActivationCode = async (
  personId: string,
  keyHex: string,
  signatureHex: string
): Promise<SignedActivationCode | null> => {
  const isSigned = (code: string) =>
    verifyActivationCodeSignature(keyHex, code, signatureHex);

  const current = await getCurrentActivationChallenge(personId);
  if (current && isSigned(current.code)) {
    return { kind: "current", challenge: current };
  }

  const challenges = await getActivationChallengesByPersonId(personId);
  const replaced = challenges.find(
    (challenge) => challenge.id !== current?.id && isSigned(challenge.code)
  );
  if (replaced) {
    return { kind: "replaced", challenge: replaced };
  }

  const staticCode = Object.keys(STATIC_ACTIVATION_CODES).find(isSigned);
  if (staticCode) {
    return { kind: "static", result: STATIC_ACTIVATION_CODES[staticCode] };
  }

  return null;
};

const sendVerificationError = (res, code: string) =>
  res.status(400).send(solarisError(400, code, "Bad Request", code));

const bindDevice = async (device, res) => {
  await saveDevice({ ...device, verified: true });
  return res.sendStatus(204);
};

export const verifyActivationCodeDevice = async (device, signature, res) => {
  if (device.verified) {
    return res
      .status(404)
      .send(
        solarisError(
          404,
          "not_found",
          "Not Found",
          `signature challenge "${device.id}" not found`
        )
      );
  }

  const signed = await findSignedActivationCode(
    device.person_id,
    device.key,
    signature
  );

  if (!signed) {
    return res
      .status(400)
      .send(
        solarisError(
          400,
          "invalid_signature",
          "Invalid Signature",
          "signature does not match the activation code"
        )
      );
  }

  if (signed.kind === "static") {
    return signed.result === "success"
      ? bindDevice(device, res)
      : sendVerificationError(res, signed.result);
  }

  if (signed.kind === "replaced" || isExpired(signed.challenge)) {
    return sendVerificationError(res, "activation_code_expired");
  }

  const { challenge } = signed;
  if (challenge.usage_count >= challenge.max_usage_count) {
    return sendVerificationError(res, "activation_code_usage_limit_reached");
  }

  await saveActivationChallenge({
    ...challenge,
    usage_count: challenge.usage_count + 1,
  });

  return bindDevice(device, res);
};

const toActivationLetterState = (challenge: ActivationChallenge) => {
  if (challenge.invalidated_at) {
    return "invalidated";
  }
  if (isExpired(challenge)) {
    return "expired";
  }
  if (challenge.usage_count >= challenge.max_usage_count) {
    return "used up";
  }
  return "live";
};

export const toActivationLetterViews = (challenges: ActivationChallenge[]) =>
  Promise.all(
    challenges.map(async (challenge) => {
      const state = toActivationLetterState(challenge);

      return {
        id: challenge.id,
        code: challenge.code,
        state,
        usage_count: challenge.usage_count,
        max_usage_count: challenge.max_usage_count,
        created_at: challenge.created_at,
        expires_at: challenge.expires_at,
        lastDeliveryEventType: challenge.delivery_events[0]?.type ?? null,
        qrSvg: state === "live" ? await toQrCodeSvg(challenge.code) : undefined,
      };
    })
  );

export const toStaticActivationCodeViews = () =>
  Promise.all(
    Object.entries(STATIC_ACTIVATION_CODES).map(async ([code, result]) => ({
      code,
      result,
      qrSvg: await toQrCodeSvg(code),
    }))
  );

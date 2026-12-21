import {
  getMobileNumber,
  saveDevice,
  getDevice,
  saveDeviceChallenge,
  getDeviceChallenge,
  deleteDeviceChallenge,
  getDevicesByPersonId,
  getPerson,
  saveActivationChallenge,
  getActivationChallenge,
  getActiveActivationChallengeByPerson,
  deleteDevice as _deleteDevice,
} from "../db";
import generateID from "../helpers/id";

const CHALLENGE_TTL_IN_MILLISECOND = 5 * 60 * 1000;
const ACTIVATION_CODE_TTL_MS = 90 * 24 * 60 * 60 * 1000;
const ACTIVATION_CODE_MAX_USES = 5;

const newChallengeDates = () => ({
  created_at: new Date().toISOString(),
  expires_at: new Date(Date.now() + CHALLENGE_TTL_IN_MILLISECOND).toISOString(),
});

const validationError = (detail: string, field: string) => ({
  errors: [
    {
      id: generateID(),
      status: 400,
      code: "validation_error",
      title: "Validation Error",
      detail,
      source: { field, message: detail },
    },
  ],
});

export const createActivationChallenge = async (req, res) => {
  // eslint-disable-next-line camelcase
  const { person_id, purpose } = req.body;

  // eslint-disable-next-line camelcase
  if (!(await getPerson(person_id))) {
    res.status(404).send({
      errors: [
        {
          id: generateID(),
          status: 404,
          code: "not_found",
          title: "Not Found",
          detail: `person "${person_id}" not found`,
        },
      ],
    });
    return;
  }

  // eslint-disable-next-line camelcase
  const existing = await getActiveActivationChallengeByPerson(person_id);
  if (existing && req.query.invalidate_existing_code !== "true") {
    res
      .status(400)
      .send(validationError("an activation code already exists", "person_id"));
    return;
  }

  const id = generateID();
  const challenge = {
    id,
    person_id,
    purpose,
    code: `mock_activation_code_${id}`,
    uses: 0,
    created_at: new Date().toISOString(),
    expires_at: new Date(Date.now() + ACTIVATION_CODE_TTL_MS).toISOString(),
    delivery_events: [],
  };

  await saveActivationChallenge(challenge);

  res.status(201).send({
    id: challenge.id,
    code: challenge.code,
    expires_at: challenge.expires_at,
  });
};

export const createActivationChallengeDeliveryEvent = async (req, res) => {
  const { id } = req.params;
  const challenge = await getActivationChallenge(id);

  if (!challenge) {
    res.status(404).send({
      errors: [
        {
          id: generateID(),
          status: 404,
          code: "not_found",
          title: "Not Found",
          detail: `activation challenge "${id}" not found`,
        },
      ],
    });
    return;
  }

  const event = { id: generateID(), ...req.body };
  challenge.delivery_events.push(event);
  await saveActivationChallenge(challenge);

  res.status(201).send(event);
};

export const createDevice = async (req, res) => {
  // eslint-disable-next-line camelcase
  const { person_id, key_type, name, key, challenge_type } = req.body;

  const isActivationCode = challenge_type === "activation_code";
  const mobileNumber = isActivationCode
    ? true
    : await getMobileNumber(person_id);

  if (!mobileNumber) {
    res.status(400).send({
      errors: [
        {
          id: generateID(),
          status: 400,
          code: "validation_error",
          title: "Validation Error",
          detail: "telephone number not found",
          source: {
            field: "number",
            message: "telephone number not found",
          },
        },
      ],
    });
    return;
  }

  const deviceId = generateID();
  const device = {
    id: deviceId,
    person_id,
    name,
    key_type,
    key,
    verified: false,
    challenge_type: isActivationCode ? "activation_code" : "sms_otp",
    created_at: new Date().toISOString(),
    signatureChallenge: {
      id: deviceId,
      type: "signature",
      ...newChallengeDates(),
    },
  };

  await saveDevice(device);

  res.status(202).send({
    id: device.id,
    challenge: device.signatureChallenge,
  });
};

export const verifyDevice = async (req, res) => {
  const { id: deviceId } = req.params;
  const { signature } = req.body;

  const device = await getDevice(deviceId);

  if (!device || device.signatureChallenge.expires_at < Date.now()) {
    res.status(404).send({
      errors: [
        {
          id: generateID(),
          status: 404,
          code: "not_found",
          title: "Not Found",
          detail: `signature challenge "${deviceId}" not found`,
        },
      ],
    });
    return;
  }

  if (!signature) {
    res.status(400).send({
      errors: [
        {
          id: generateID(),
          status: 400,
          code: "validation_error",
          title: "Validation Error",
          detail: "length (0) out of bounds (min: 1, max: 2048)",
          source: {
            field: "signature",
            message: "length (0) out of bounds (min: 1, max: 2048)",
          },
        },
      ],
    });
    return;
  }

  if (device.challenge_type === "activation_code") {
    const activation = await getActiveActivationChallengeByPerson(
      device.person_id
    );
    const activationError = (code: string) => ({
      errors: [
        {
          id: generateID(),
          status: 400,
          code,
          title: "Bad Request",
          detail: code,
        },
      ],
    });

    if (!activation || new Date(activation.expires_at).getTime() < Date.now()) {
      res.status(400).send(activationError("activation_code_expired"));
      return;
    }

    if (activation.uses >= ACTIVATION_CODE_MAX_USES) {
      res
        .status(400)
        .send(activationError("activation_code_usage_limit_reached"));
      return;
    }

    activation.uses += 1;
    await saveActivationChallenge(activation);
  }

  await saveDevice({
    ...device,
    verified: true,
  });

  res.sendStatus(204);
};

export const getDeviceInfo = async (req, res) => {
  const { id: deviceId } = req.params;

  const device = await getDevice(deviceId);

  if (!device || !device.verified) {
    res.status(404).send({
      errors: [
        {
          id: generateID(),
          status: 404,
          code: "not_found",
          title: "Not Found",
          detail: `device "${deviceId}" not found`,
        },
      ],
    });
    return;
  }

  res.send({
    id: device.id,
    person_id: device.person_id,
    name: device.name,
    created_at: device.signatureChallenge.created_at,
  });
};

export const deleteDevice = async (req, res) => {
  const { id: deviceId } = req.params;

  const device = await getDevice(deviceId);

  if (!device) {
    res.status(404).send({
      errors: [
        {
          id: generateID(),
          status: 404,
          code: "not_found",
          title: "Not Found",
          detail: `device "${deviceId}" not found`,
        },
      ],
    });
    return;
  }

  await _deleteDevice(deviceId, device.person_id);

  res.status(204).send();
};

export const createDeviceChallenge = async (req, res) => {
  const { device_id: deviceId } = req.body;

  const device = await getDevice(deviceId);

  if (!device || !device.verified) {
    res.status(400).send({
      errors: [
        {
          id: generateID(),
          status: 400,
          code: "validation_error",
          title: "Validation Error",
          detail: "device-id invalid",
          source: {
            field: "device_id",
            message: "device-id invalid",
          },
        },
      ],
    });
    return;
  }

  const deviceChallenge = {
    id: generateID(),
    type: "device",
    string_to_sign: generateID(),
    ...newChallengeDates(),
  };

  await saveDeviceChallenge(deviceChallenge);

  res.status(201).send(deviceChallenge);
};

export const verifyDeviceChallenge = async (req, res) => {
  const { id: deviceChallengeId } = req.params;
  const { signature } = req.body;

  const deviceChallenge = await getDeviceChallenge(deviceChallengeId);

  if (!deviceChallenge || deviceChallengeId.expires_at < Date.now()) {
    res.status(404).send({
      errors: [
        {
          id: generateID(),
          status: 404,
          code: "not_found",
          title: "Not Found",
          detail: `device challenge "${deviceChallengeId}" not found`,
        },
      ],
    });
    return;
  }

  if (!signature) {
    res.status(400).send({
      errors: [
        {
          id: generateID(),
          status: 400,
          code: "validation_error",
          title: "Validation Error",
          detail: "length (0) out of bounds (min: 1, max: 2048)",
          source: {
            field: "signature",
            message: "length (0) out of bounds (min: 1, max: 2048)",
          },
        },
      ],
    });
    return;
  }

  await deleteDeviceChallenge(deviceChallengeId);

  res.status(204).send("Challenge successful");
};

export const listDeviceKeys = async (req, res) => {
  const { id: deviceId } = req.params;

  const device = await getDevice(deviceId);

  if (!device || !device.verified) {
    res.status(404).send({
      errors: [
        {
          id: generateID(),
          status: 404,
          code: "not_found",
          title: "Not Found",
          detail: `device "${deviceId}" not found`,
        },
      ],
    });
    return;
  }

  const deviceKeys = device.keys || [
    {
      person_id: device.person_id,
      device_id: deviceId,
      name: device.name,
      keys: [{ key_id: generateID(), key_purpose: "unrestricted" }],
    },
  ];

  res.status(200).send(deviceKeys);
};

export const addDeviceKey = async (req, res) => {
  const { id: deviceId } = req.params;
  const keyData: {
    key: string;
    key_type: "ecdsa-p256";
    key_purpose: "restricted" | "unrestricted";
    device_signature: {
      signature_key_purpose: "restricted" | "unrestricted";
      signature: string;
    };
  } = req.body;

  const device = await getDevice(deviceId);

  if (!device || !device.verified) {
    res.status(404).send({
      errors: [
        {
          id: generateID(),
          status: 404,
          code: "not_found",
          title: "Not Found",
          detail: `device "${deviceId}" not found`,
        },
      ],
    });
    return;
  }

  const deviceKeys = device.keys || [
    {
      person_id: device.person_id,
      device_id: deviceId,
      name: device.name,
      keys: [{ key_id: generateID(), key_purpose: "unrestricted" }],
    },
  ];

  const keyId = generateID();

  deviceKeys.push({
    person_id: device.person_id,
    device_id: deviceId,
    name: device.name,
    keys: [{ key_id: keyId, ...keyData }],
  });

  device.keys = deviceKeys;

  await saveDevice(device);

  res.status(201).send({ id: keyId });
};

export const getDevices = async (req, res) => {
  const { person_id: personId } = req.query;
  const person = await getPerson(personId);
  if (!person) {
    return res.status(404).send({
      errors: [
        {
          id: generateID(),
          status: 404,
          code: "not_found",
          title: "Not Found",
          detail: `person "${personId}" not found`,
        },
      ],
    });
  }

  const devices = await getDevicesByPersonId(personId);
  const verifiedDevices = devices.filter((device) => device.verified);

  res.status(200).send(verifiedDevices);
};

/* eslint-disable @typescript-eslint/camelcase */
import _ from "lodash";
import jose from "node-jose";
import * as express from "express";
import HttpStatusCodes from "http-status";

import * as db from "../db";
import * as log from "../logger";

import {
  Card,
  CardData,
  CardDetails,
  CardStatus,
  CaseResolution,
  MockPerson,
} from "../helpers/types";

import * as cardHelpers from "../helpers/cards";
import getFraudWatchdog from "../helpers/fraudWatchdog";
import generateID from "../helpers/id";

// Solaris activates a virtual card on its own shortly after creating it
export const VIRTUAL_CARD_ACTIVATION_DELAY_MS = 2000;

const keyStore = jose.JWK.createKeyStore();
const changePinKeyId = generateID();
keyStore.generate("RSA", 2048, {
  kid: changePinKeyId,
  alg: "RSA-OAEP-256",
  use: "enc",
});

type RequestExtendedWithCardData = express.Request & {
  cardData: CardData;
};

export const replaceCardHandler = async (
  req: RequestExtendedWithCardData,
  res: express.Response
) => {
  try {
    const person = await db.findPersonByAccount({
      id: req.cardData.card.account_id,
    });
    const business = await db.findBusinessByAccount({
      id: req.cardData.card.account_id,
    });

    const entity = business || person;

    const { card: newCard, cardDetails } = await cardHelpers.replaceCard(
      req.body,
      req.cardData.card,
      req.cardData.cardDetails
    );

    const errors = await cardHelpers.validateCardData(newCard);

    if (errors.length > 0) {
      res.status(errors[0].status).send({
        errors,
      });
      return;
    }
    newCard.representation.line_1 = newCard.representation.line_1.replace(
      /\//g,
      " "
    );

    req.cardData.card = newCard;
    req.cardData.cardDetails = cardDetails;

    await db.saveCardData(req.cardData, entity);

    log.info("(replaceCardHandler) Card replaced", { newCard, cardDetails });

    res.status(HttpStatusCodes.CREATED).send({
      id: newCard.id,
      status: newCard.status,
    });
  } catch (err) {
    log.error("(replaceCardHandler) Error occurred", err);

    res.status(HttpStatusCodes.INTERNAL_SERVER_ERROR).send({
      errors: [
        {
          id: generateID(),
          status: 500,
          code: "generic_error",
          title: "Generic error",
          detail: `generic error.`,
        },
      ],
    });
  }
};

export const createCardHandler = async (
  req: express.Request,
  res: express.Response
) => {
  const { person_id: personId, account_id: accountId } = req.params;

  try {
    const person = await db.findPersonByAccount({ id: accountId });
    const business = await db.findBusinessByAccount({ id: accountId });

    if (!person && !business) {
      res.status(HttpStatusCodes.NOT_FOUND).send({
        errors: [
          {
            id: generateID(),
            status: 404,
            code: "model_not_found",
            title: "Model Not Found",
            detail: `Couldn't find 'Solaris::Person' or 'Solaris::Business' for id '${personId}'.`,
          },
        ],
      });
      return;
    }

    const { card, cardDetails } = cardHelpers.createCard(
      req.body,
      personId,
      accountId
    );
    const personValidationErrors = await cardHelpers.validatePersonData(
      personId
    );
    const cardValidationErrors = await cardHelpers.validateCardData(
      card,
      cardDetails
    );
    const errors = personValidationErrors.concat(cardValidationErrors);

    if (errors.length > 0) {
      res.status(errors[0].status).send({
        errors,
      });
      return;
    }

    const cardFromRedis = await db.getCardData(card.id);

    if (cardFromRedis) {
      res.status(HttpStatusCodes.BAD_REQUEST).send({
        errors: [
          {
            id: generateID(),
            status: HttpStatusCodes.BAD_REQUEST,
            code: "card_already_exists",
            title: "Card Already Exists",
            detail: `Card with id '${card.id}' already exists.`,
          },
        ],
      });
      return;
    }

    card.representation.line_1 = card.representation.line_1.replace(/\//g, " ");
    const cardData = { card, cardDetails, controls: [] };

    await db.saveCardReference(cardDetails.reference);
    await db.saveCardData(cardData, business || person, false);

    log.info("(createCardHandler) Card created", { card, cardDetails });

    res.status(HttpStatusCodes.CREATED).send({
      id: card.id,
      status: card.status,
    });

    if (card.type.startsWith("VIRTUAL_")) {
      setTimeout(() => {
        cardHelpers
          .changeCardStatus({ personId, accountId }, card.id, CardStatus.ACTIVE)
          .catch((err) =>
            log.error("(createCardHandler) Virtual card activation failed", err)
          );
      }, VIRTUAL_CARD_ACTIVATION_DELAY_MS);
    }
  } catch (err) {
    log.error("(createCardHandler) Error occurred", err);

    res.status(HttpStatusCodes.INTERNAL_SERVER_ERROR).send({
      errors: [
        {
          id: generateID(),
          status: 500,
          code: "generic_error",
          title: "Generic error",
          detail: `generic error.`,
        },
      ],
    });
  }
};

export const getAccountCardsHandler = async (
  req: express.Request,
  res: express.Response
) => {
  const { account_id: accountId } = req.params;
  const person = await db.findPersonByAccount({ id: accountId });
  const business = await db.findBusinessByAccount({ id: accountId });

  if (!person && !business) {
    res.status(HttpStatusCodes.NOT_FOUND).send({
      errors: [
        {
          id: generateID(),
          status: 404,
          code: "model_not_found",
          title: "Model Not Found",
          detail: `Couldn't find 'Solaris::Account' for id '${accountId}'.`,
        },
      ],
    });
    return;
  }

  res.status(HttpStatusCodes.OK).send(cardHelpers.getCards(person, business));
};

export const getCardHandler = async (
  req: RequestExtendedWithCardData,
  res: express.Response
) => {
  res.send(req.cardData.card);
};

const handleCardActivationError = (
  err: Error,
  card: Card,
  res: express.Response
) => {
  if (
    err.message === cardHelpers.CardErrorCodes.CARD_ACTIVATION_INVALID_STATUS
  ) {
    res.status(HttpStatusCodes.BAD_REQUEST).send({
      errors: [
        {
          id: generateID(),
          status: 400,
          code: "invalid_model",
          title: "Validation Error",
          detail: `card is in ${card.status} status`,
          source: {
            field: "card",
            message: `is in ${card.status} status`,
          },
        },
      ],
    });
    return;
  }

  if (err.message === cardHelpers.CardErrorCodes.VERIFICATION_TOKEN_TOO_LONG) {
    res.status(HttpStatusCodes.BAD_REQUEST).send({
      errors: [
        {
          id: generateID(),
          status: 400,
          code: "invalid_model",
          title: "Validation Error",
          detail: "verification_token must be at the most 6 characters long",
          source: {
            field: "verification_token",
            message: "must be at the most 6 characters long",
          },
        },
      ],
    });
    return;
  }

  if (err.message === cardHelpers.CardErrorCodes.INVALID_VERIFICATION_TOKEN) {
    res.status(HttpStatusCodes.BAD_REQUEST).send({
      errors: [
        {
          id: generateID(),
          status: 400,
          code: cardHelpers.CardErrorCodes.INVALID_VERIFICATION_TOKEN,
          title: "Invalid Verification Token",
          detail: "Invalid Verification Token",
        },
      ],
    });
    return;
  }

  throw err;
};

export const activateCardHandler = async (
  req: RequestExtendedWithCardData,
  res: express.Response
) => {
  try {
    const updatedCard = await cardHelpers.activateCard(req.cardData);
    res.status(HttpStatusCodes.CREATED).send(updatedCard);
  } catch (err) {
    handleCardActivationError(err, req.cardData.card, res);
  }
};

export const cardMiddleware = async (req, res, next) => {
  const { card_id: cardId } = req.params;
  const cardData = await db.getCardData(cardId);

  if (!cardData) {
    return res.status(HttpStatusCodes.NOT_FOUND).send({
      errors: [
        {
          id: generateID(),
          status: HttpStatusCodes.NOT_FOUND,
          code: "model_not_found",
          title: "Model Not Found",
          detail: `Couldn't find 'Solaris::CardAccount' for id '${cardId}'.`,
        },
      ],
    });
  }

  req.cardData = cardData;

  next();
};

export const cardStatusMiddleware =
  (states: CardStatus[]) =>
  async (
    req: RequestExtendedWithCardData,
    res: express.Response,
    next: express.NextFunction
  ) => {
    if (!states.includes(req.cardData.card.status)) {
      // this is custom error, couldn't test it with Solaris sandbox and production
      res.status(HttpStatusCodes.BAD_REQUEST).send({
        errors: [
          {
            id: generateID(),
            status: HttpStatusCodes.BAD_REQUEST,
            detail: `card in invalid state.`,
          },
        ],
      });
      return;
    }

    next();
  };

export const createCardSpendingLimitsHandler = async (
  req: express.Request,
  res: express.Response
) => {
  const limits = await cardHelpers.createCardSpendingLimit(req, res);
  res.status(HttpStatusCodes.CREATED).send(limits);
};

export const deleteCardSpendingLimitsHandler = async (
  req: express.Request,
  res: express.Response
) => {
  const { id } = req.params;

  await cardHelpers.deleteCardSpendingLimit(id);
  res.sendStatus(HttpStatusCodes.NO_CONTENT);
};

export const indexCardSpendingLimitsHandler = async (
  req: express.Request,
  res: express.Response
) => {
  const {
    filter: { scope, scope_id: scopeId },
  } = req.query as any;

  const spendingLimits = await cardHelpers.indexCardSpendingLimit(
    scope,
    scopeId
  );
  res.status(HttpStatusCodes.OK).send(spendingLimits);
};

export const confirmFraudHandler = async (
  req: RequestExtendedWithCardData,
  res: express.Response
) => {
  const { fraud_case_id: fraudCaseId } = req.params;
  await getFraudWatchdog().confirmFraud(fraudCaseId);
  const response = {
    id: fraudCaseId,
    resolution: CaseResolution.CONFIRMED,
  };
  res.status(HttpStatusCodes.OK).send(response);
};

export const whitelistCardHandler = async (
  req: RequestExtendedWithCardData,
  res: express.Response
) => {
  const { fraud_case_id: fraudCaseId } = req.params;
  await getFraudWatchdog().whitelistCard(fraudCaseId);
  const response = {
    id: fraudCaseId,
    resolution: CaseResolution.WHITELISTED,
    // https://docs.solarisbank.com/sbdf35fw/api/v1/#5jDUgtyQ-post-whitelist-a-card
    // Card whitelisting timespan, during which the card will not be declined,
    // should the transaction be retried. Timespan is set to 10 mins.
    whitelisted_until: new Date(
      new Date().getTime() + 10 * 60000
    ).toISOString(),
  };
  res.status(HttpStatusCodes.OK).send(response);
};

export const blockCardHandler = async (
  req: RequestExtendedWithCardData,
  res: express.Response
) => {
  const {
    person_id: personId,
    account_id: accountId,
    id: cardId,
    status,
  } = req.cardData.card;

  if (![CardStatus.ACTIVE, CardStatus.BLOCKED].includes(status)) {
    res.status(HttpStatusCodes.BAD_REQUEST).send({
      errors: [
        {
          id: generateID(),
          status: 400,
          code: "invalid_status",
          title: "Invalid Status",
          detail: `Expected the status for 'Solaris::PlasticCard' to be 'BLOCKED' but was '${status}'.`,
        },
      ],
    });
    return;
  }

  const updatedCard = await cardHelpers.changeCardStatus(
    { personId, accountId },
    cardId,
    CardStatus.BLOCKED
  );

  res.send(updatedCard);
};

export const unblockCardHandler = async (
  req: RequestExtendedWithCardData,
  res: express.Response
) => {
  const {
    person_id: personId,
    account_id: accountId,
    id: cardId,
    status,
  } = req.cardData.card;

  // Solaris sandbox and production does not throw an error in any case.
  // When card is in different state than BLOCK, card details are simply returned.
  if (status !== CardStatus.BLOCKED) {
    res.send(req.cardData.card);
    return;
  }

  const updatedCard = await cardHelpers.changeCardStatus(
    { personId, accountId },
    cardId,
    CardStatus.ACTIVE
  );

  res.send(updatedCard);
};

export const changePINCardHandler = async (
  req: RequestExtendedWithCardData,
  res: express.Response
) => {
  const { pin } = req.body;

  const pinValidationErrors = cardHelpers.validatePIN(pin || "");
  if (pinValidationErrors.length) {
    res.status(HttpStatusCodes.BAD_REQUEST).send({
      errors: pinValidationErrors,
    });
    return;
  }

  const changeRequestResponse = await cardHelpers.changePIN(
    req.cardData.card,
    pin
  );
  res.status(HttpStatusCodes.ACCEPTED).send(changeRequestResponse);
};

// Confirms a card PIN change request. Called by the change request confirm
// route, which resolves the person from person_id (SMS TAN) or device_id
// (device signing).
export const confirmChangeCardPINHandler = async (
  req: express.Request,
  res: express.Response,
  person: MockPerson
) => {
  const { tan, signature } = req.body;

  const { change_request_id: changeRequestId } = req.params;
  const { changeRequest } = person;

  if (changeRequest?.changeRequestId !== changeRequestId) {
    res.status(HttpStatusCodes.NOT_FOUND).send({
      errors: [
        {
          id: generateID(),
          status: HttpStatusCodes.NOT_FOUND,
          code: "model_not_found",
          title: "Model Not Found",
          detail: `Couldn't find 'Solaris::Changeset' for id '${changeRequestId}'.`,
        },
      ],
    });
    return;
  }

  // A device-signed request carries a signature instead of a TAN
  if (!signature && changeRequest.token !== tan) {
    res.status(HttpStatusCodes.UNPROCESSABLE_ENTITY).send({
      errors: [
        {
          id: generateID(),
          status: HttpStatusCodes.UNPROCESSABLE_ENTITY,
          code: "invalid_tan",
          title: "Invalid Tan",
          detail: `The TAN (${tan}) is invalid`,
        },
      ],
    });
    return;
  }

  const confirmResponse = await cardHelpers.confirmChangeCardPIN(
    person,
    changeRequest
  );
  res.status(confirmResponse.response_code).send(confirmResponse);
};

export const closeCardHandler = async (
  req: RequestExtendedWithCardData,
  res: express.Response
) => {
  const updatedCard = await cardHelpers.changeCardStatus(
    {
      personId: req.cardData.card.person_id,
      accountId: req.cardData.card.account_id,
    },
    req.cardData.card.id,
    CardStatus.CLOSED
  );
  res.send(updatedCard);
};

export const pushProvisioningHandler = async (
  req: RequestExtendedWithCardData,
  res: express.Response
) => {
  const { card } = req.cardData;
  const { wallet_type: walletType } = req.params;

  if (!["google", "apple_encrypted"].includes(walletType)) {
    res.status(HttpStatusCodes.BAD_REQUEST).send({
      errors: [
        {
          id: generateID(),
          status: HttpStatusCodes.BAD_REQUEST,
          code: "invalid_wallet_type_for_push_provisioning",
          title: "Invalid Wallet Type",
          detail: `wallet type ${walletType} is not supported`,
        },
      ],
    });
    return;
  }

  const requiredFields =
    walletType === "google"
      ? ["client_wallet_account_id", "client_device_id", "client_app_id"]
      : ["nonce", "nonce_signature", "certificates"];

  const handler =
    walletType === "google"
      ? cardHelpers.enableGooglePay
      : cardHelpers.enableApplePay;

  const errors = requiredFields
    .filter((fieldName) => !_.get(req.body, fieldName))
    .map((fieldName) => ({
      id: generateID(),
      status: HttpStatusCodes.BAD_REQUEST,
      code: "validation_error",
      title: "Validation Error",
      detail: `${fieldName} is missing`,
      source: {
        field: `${fieldName}`,
        message: "is missing",
      },
    }));

  if (errors.length) {
    res.status(errors[0].status).send({
      errors,
    });
    return;
  }

  res
    .status(HttpStatusCodes.CREATED)
    .send({ wallet_payload: await handler(req.cardData) });
};

export const getVirtualCardDetails = async (
  req: RequestExtendedWithCardData,
  res: express.Response
) => {
  const {
    body: {
      jwk,
      jwe: { alg, enc },
    },
    cardData,
  } = req;

  const { card, cardDetails } = cardData;

  if (card.status === CardStatus.PROCESSING) {
    res.status(500).send({
      errors: [
        {
          id: generateID(),
          status: 500,
          code: "generic_error",
          title: "Generic Error",
          detail: "There was an error.",
        },
      ],
    });
    return;
  }

  const errors = [
    "device_id",
    "signature",
    "jwk",
    "jwk[kty]",
    "jwk[n]",
    "jwk[e]",
    "jwe",
    "jwe[alg]",
    "jwe[enc]",
  ]
    .filter((fieldName) => !_.get(req.body, fieldName))
    .map((fieldName) => ({
      id: generateID(),
      status: 400,
      code: "validation_error",
      title: "Validation Error",
      detail: `${fieldName} is missing`,
      source: {
        field: `${fieldName}`,
        message: "is missing",
      },
    }));

  if (errors.length) {
    res.status(errors[0].status).send({
      errors,
    });
    return;
  }

  const SUPPORTED_ALG = ["RSA1_5", "RSA_OAEP_256", "RSA_OAEP_256_ANDROID"];

  if (!SUPPORTED_ALG.includes(alg)) {
    const validAlgMessage = `Valid: ${SUPPORTED_ALG.map(
      (algorithm) => `'${algorithm}'`
    ).join(", ")}`;
    res.status(400).send({
      errors: [
        {
          id: generateID(),
          status: 400,
          code: "validation_error",
          title: "Validation Error",
          detail: `jwe[alg] is not valid. ${validAlgMessage}`,
          source: {
            field: "jwe[alg]",
            message: `is not valid. ${validAlgMessage}`,
          },
        },
      ],
    });
    return;
  }

  const cardDetailsForEncryption = {
    pan: cardDetails.cardNumber,
    cvc: cardDetails.cvv,
    expires_at: card.expiration_date,
    line_1: card.representation.line_1,
  };

  try {
    const result = await jose.JWE.createEncrypt(
      { format: "compact", enc, alg },
      jwk
    )
      .update(Buffer.from(JSON.stringify(cardDetailsForEncryption)))
      .final();
    res.send({ data: result });
  } catch (err) {
    log.error("An error occurred when fetching virtual card details", err);
    res.status(500).send(err);
  }
};

export const getCardLatestPINKeyHandler = async (
  req: RequestExtendedWithCardData,
  res: express.Response
) => {
  const key = keyStore.get(changePinKeyId);
  res.send(key.toJSON());
};

export const createCardPINUpdateRequestHandler = async (
  req: RequestExtendedWithCardData,
  res: express.Response
) => {
  const decryptedData = await jose.JWE.createDecrypt(keyStore).decrypt(
    req.body.encrypted_pin
  );
  const { pin } = JSON.parse(decryptedData.payload.toString());

  const pinValidationErrors = cardHelpers.validatePIN(pin || "");
  if (pinValidationErrors.length) {
    res.status(HttpStatusCodes.BAD_REQUEST).send({
      errors: pinValidationErrors,
    });
    return;
  }

  const person = await db.getPerson(req.cardData.card.person_id);

  const entity = person.businessId
    ? await db.getBusiness(person.businessId)
    : person;

  req.cardData.cardDetails.pin = pin;

  await db.saveCardData(req.cardData, entity);

  res.send({});
};

export const changeCardPINWithChangeRequestHandler = async (
  req: RequestExtendedWithCardData,
  res: express.Response
) => {
  const decryptedData = await jose.JWE.createDecrypt(keyStore).decrypt(
    req.body.encrypted_pin
  );
  const { pin } = JSON.parse(decryptedData.payload.toString());

  const pinValidationErrors = cardHelpers.validatePIN(pin || "");
  if (pinValidationErrors.length) {
    res.status(HttpStatusCodes.BAD_REQUEST).send({
      errors: pinValidationErrors,
    });
    return;
  }

  const changeRequestResponse = await cardHelpers.changePIN(
    req.cardData.card,
    pin
  );
  res.status(HttpStatusCodes.ACCEPTED).send(changeRequestResponse);
};

/* eslint-enable @typescript-eslint/camelcase */

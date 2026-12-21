import _ from "lodash";
import type { Request, Response } from "express";
import moment from "moment";
import HttpStatusCodes from "http-status";
import {
  getPerson,
  savePerson,
  findPersons,
  getTaxIdentifications,
  getMobileNumber,
  saveMobileNumber,
  deleteMobileNumber,
  saveSepaDirectDebitReturn,
  getDevicesByPersonId,
  saveTaxIdentifications,
  getDeviceConsents,
  getDeviceActivities,
  getWebhooks,
  findPerson,
  saveDeviceIdToPersonId,
  deleteDevice,
  _getAllDevices,
  saveAccountToEntity,
  _getPersons,
  redlock,
  saveQuestionSetIdToPersonId,
  findBusinesses,
  getBusiness,
  saveBusiness,
  getCardData,
  getActivationChallengesByPersonId,
} from "../db";
import {
  createSepaDirectDebitReturn,
  triggerSepaDirectDebitReturnWebhook,
} from "../helpers/sepaDirectDebitReturn";
import { shouldReturnJSON } from "../helpers";
import { triggerWebhook } from "../helpers/webhooks";
import { SEIZURE_STATUSES } from "./seizures";
import {
  ActivationChallengeConflictError,
  addDeliveryEvent,
  createActivationChallenge,
  expireActivationChallenge,
  solarisError,
  toActivationLetterViews,
  toStaticActivationCodeViews,
} from "./activationChallenges";

import * as log from "../logger";
import { changeCardStatus, upsertProvisioningToken } from "../helpers/cards";
import { createReservation, updateReservation } from "../helpers/reservations";
import { createCreditPresentment } from "../helpers/creditPresentment";
import {
  TransactionType,
  BookingType,
  CardStatus,
  PersonWebhookEvent,
  AccountWebhookEvent,
  TransactionWebhookEvent,
  IdentificationStatus,
  ScreeningProgress,
  RiskClarificationStatus,
  CustomerVettingStatus,
  MockPerson,
  Booking,
  BusinessWebhookEvent,
  MockBusiness,
  CardData,
  SCHEDULED_TRANSFER_TYPE,
} from "../helpers/types";
import {
  changeFreelancerOverdraftInterestRate,
  changeOverdraftApplicationStatus,
  issueInterestAccruedBooking,
} from "../helpers/overdraft";
import generateID from "../helpers/id";
import { storePersonInSortedSet } from "../helpers/persons";
import { createQuestionSet } from "../helpers/questionsAndAnswers";
import { isQuestionSetComplete } from "./questions";
import {
  changeBusinessIdentificationStatus,
  addBusinessMissingInformation,
} from "./business/identification";

const triggerIdentificationWebhook = (payload, personId?: string) =>
  triggerWebhook({
    type: PersonWebhookEvent.IDENTIFICATION,
    payload,
  });

const triggerAccountBlockWebhook = async (person: MockPerson) => {
  const { iban, id: accountId, locking_status: lockingStatus } = person.account;

  const payload = {
    account_id: accountId,
    person_id: person.id,
    business_id: null,
    locking_status: lockingStatus,
    updated_at: new Date().toISOString(),
    iban,
  };

  await triggerWebhook({
    type: AccountWebhookEvent.ACCOUNT_BLOCK,
    payload,
  });
};

export const triggerBookingsWebhook = async (
  entity: MockPerson | MockBusiness,
  bookingOrTransaction: {
    amount: { value: number };
    booking_type: BookingType;
  },
  accountId?: string
) => {
  const payload = {
    ...bookingOrTransaction,
    account_id: accountId || entity.account.id,
  };
  await triggerWebhook({
    type: TransactionWebhookEvent.BOOKING,
    payload,
  });
};

export const addAccountSeizureProtectionHandler = async (req, res) => {
  const { email } = req.params;

  const {
    currentBlockedAmount,
    protectedAmount,
    protectedAmountExpiring,
    protectedAmountExpiringDate,
  } = req.body;

  const person = await findPerson((p) => p.email === email);

  if (!person?.account) return null;

  person.account = {
    ...person.account,
    seizure_protection: {
      current_blocked_amount: {
        value: currentBlockedAmount,
        currency: "EUR",
        unit: "cents",
      },
      protected_amount: {
        value: protectedAmount,
        currency: "EUR",
        unit: "cents",
      },
      protected_amount_expiring: {
        value: protectedAmountExpiring,
        currency: "EUR",
        unit: "cents",
      },
      protected_amount_expiring_date: protectedAmountExpiringDate,
    },
  };

  await savePerson(person);

  if (shouldReturnJSON(req)) {
    res.status(200).send(person.account);
  } else {
    res.redirect("back");
  }
};

export const deleteAccountSeizureProtectionHandler = async (req, res) => {
  const { email } = req.params;

  const person = await findPerson((p) => p.email === email);

  if (!person?.account) return null;

  person.account = {
    ...person.account,
    seizure_protection: null,
  };

  await savePerson(person);

  if (shouldReturnJSON(req)) {
    res.status(204).send();
  } else {
    res.redirect("back");
  }
};

/**
 * Handles changes on the provisioning token and redirects back to refresh data.
 * Reads the personId and cardId from the url params and the status (if sent) from the body.
 * @param req {Express.Request}
 * @param res {Express.Response}
 */
export const provisioningTokenHandler = async (req, res) => {
  const { personId, cardId } = req.params;
  const { status } = req.body;
  await upsertProvisioningToken(personId, cardId, status);
  res.redirect("back");
};

export const listPersons = async (req, res) => {
  const limit = req.query.limit || 100;
  const persons = await findPersons({ limit });
  res.render("persons", { persons });
};

export const listBusinesses = async (req, res) => {
  const limit = req.query.limit || 100;
  const businesses = await findBusinesses({ limit });

  await Promise.all(
    businesses.map(async (business: MockBusiness) => {
      try {
        const legalRepresentative = business.legalRepresentatives?.[0];
        if (!legalRepresentative) {
          return;
        }

        const person = await getPerson(
          legalRepresentative.legal_representative_id
        );
        business.meta = business.meta || {};
        business.meta.email = person.email;
      } catch (err) {
        log.error("Error fetching person for legal representative", err);
      }
    })
  );

  res.render("businesses", { businesses });
};

export const listWebhooks = async (req, res) => {
  const webhooks = await getWebhooks();
  res.json(webhooks);
};

export const listPersonsCards = async (req, res) => {
  let cards: CardData[] = [];
  const person = await getPerson(req.params.id);
  let business = null;
  if (person.businessId) {
    business = await getBusiness(person.businessId);
    cards =
      business.account?.cards
        ?.filter((card: CardData) => card.card.person_id === person.id)
        ?.reverse() || [];
  } else {
    cards = person.account?.cards?.reverse() || [];
  }
  res.render("cards", { person, cards });
};

export const getPersonHandler = async (req, res) => {
  const person = await getPerson(req.params.id);

  if (!person) {
    return res.status(HttpStatusCodes.NOT_FOUND).send({
      message: "Couldn't find person",
      details: req.params,
    });
  }

  const jsonResponse = shouldReturnJSON(req);
  const id = person.id;

  const [
    mobileNumber,
    taxIdentifications,
    devices,
    deviceMonitoringActivities,
    deviceMonitoringConsents,
    activationChallenges,
  ] = await Promise.all([
    getMobileNumber(id),
    getTaxIdentifications(id),
    getDevicesByPersonId(id),
    !jsonResponse && getDeviceActivities(id),
    !jsonResponse && getDeviceConsents(id),
    !jsonResponse && getActivationChallengesByPersonId(id),
  ]);

  if (jsonResponse) {
    res.send(person);
  } else {
    res.render("person", {
      person,
      mobileNumber,
      taxIdentifications,
      devices,
      identifications: person.identifications,
      SEIZURE_STATUSES,
      deviceMonitoringActivities,
      deviceMonitoringConsents,
      activationLetters: await toActivationLetterViews(activationChallenges),
      staticActivationCodes: await toStaticActivationCodeViews(),
    });
  }
};

export const getBusinessHandler = async (req, res) => {
  const business = await getBusiness(req.params.id);

  if (!business) {
    return res.status(HttpStatusCodes.NOT_FOUND).send({
      message: "Couldn't find business",
      details: req.params,
    });
  }

  const jsonResponse = shouldReturnJSON(req);
  const id = business.id;

  if (jsonResponse) {
    res.send(business);
  } else {
    res.render("business", {
      business,
      SEIZURE_STATUSES,
    });
  }
};

export const updatePersonHandler = async (req, res) => {
  const person = await getPerson(req.params.id);

  Object.keys(req.body).forEach((key) => {
    person[key] = req.body[key];
  });

  person.address = person.address || {};
  person.address.line_1 = req.body.line_1;
  person.address.line_2 = req.body.line_2;
  person.address.postal_code = req.body.postal_code;
  person.address.city = req.body.city;
  person.address.country = req.body.country;
  person.screening_progress = req.body.screeningProgress;
  person.risk_classification_status = req.body.riskClassificationStatus;
  person.customer_vetting_status = req.body.customerVettingStatus;

  if (person.fatca_relevant === "null") {
    person.fatca_relevant = null;
  } else if (person.fatca_relevant === "true") {
    person.fatca_relevant = true;
  } else if (person.fatca_relevant === "false") {
    person.fatca_relevant = false;
  }

  if (!req.body.mobile_number) {
    await deleteMobileNumber(person.id);
  }

  let questionSet = null;
  const hasQuestionSetEligibleStatus =
    req.body.customerVettingStatus ===
      CustomerVettingStatus.INFORMATION_REQUESTED ||
    req.body.riskClassificationStatus ===
      RiskClarificationStatus.INFORMATION_REQUESTED;

  const shouldGenerateQuestionSet =
    hasQuestionSetEligibleStatus &&
    (!person.questionSet || isQuestionSetComplete(person.questionSet));

  if (shouldGenerateQuestionSet) {
    questionSet = await createQuestionSet(person.id);
    person.questionSet = questionSet;
    await saveQuestionSetIdToPersonId(person.id, questionSet.id);
  }

  await savePerson(person);

  await triggerWebhook({
    type: PersonWebhookEvent.PERSON_CHANGED,
    payload: {},
    extraHeaders: { "solaris-entity-id": person.id },
  });

  if (questionSet) {
    await triggerWebhook({
      type: PersonWebhookEvent.QUESTIONS_REQUIRE_RESPONSE,
      payload: {
        question_set_id: questionSet.id,
        ...questionSet,
      },
    });
  }

  res.redirect(`/__BACKOFFICE__/person/${person.id}`);
};

export const updateBusinessHandler = async (req, res) => {
  const business = await getBusiness(req.params.id);

  Object.keys(req.body).forEach((key) => {
    business[key] = req.body[key];
  });

  business.name = req.body.name;

  business.customer_vetting_status = req.body.customerVettingStatus;
  business.risk_classification_status = req.body.riskClassificationStatus;
  business.screening_progress = req.body.screeningProgress;

  await saveBusiness(business);

  await triggerWebhook({
    type: BusinessWebhookEvent.BUSINESS_CHANGED,
    payload: {},
    extraHeaders: { "solaris-entity-id": business.id },
  });

  res.redirect(`/__BACKOFFICE__/business/${business.id}`);
};

const shouldMarkMobileNumberAsVerified = (identification) =>
  [
    IdentificationStatus.PENDING_SUCCESSFUL,
    IdentificationStatus.SUCCESSFUL,
  ].includes(identification.status) && identification.method === "idnow";

export const setIdentification = async (req, res) => {
  const identification = req.body;
  const { skipSettingScreeningValues } = req.body;
  const personSolarisId = req.params.id;
  const person = await getPerson(personSolarisId);
  person.identifications[identification.id] = identification;

  // TODO: assign these values manually from the backend tests and remove this
  if (
    !(skipSettingScreeningValues === "true") &&
    [
      IdentificationStatus.SUCCESSFUL,
      IdentificationStatus.PENDING_SUCCESSFUL,
    ].includes(identification.status)
  ) {
    person.screening_progress = ScreeningProgress.SCREENED_ACCEPTED;
    person.risk_classification_status = RiskClarificationStatus.RISK_ACCEPTED;
    person.customer_vetting_status = CustomerVettingStatus.RISK_ACCEPTED;
  }

  await savePerson(person);

  if (shouldMarkMobileNumberAsVerified(identification)) {
    const mobileNumber = await getMobileNumber(identification.person_id);
    if (mobileNumber) {
      mobileNumber.verified = true;
      await saveMobileNumber(identification.person_id, mobileNumber);
    }
  }

  await triggerIdentificationWebhook(
    {
      id: identification.id,
      url: identification.url,
      person_id: identification.person_id,
      completed_at: identification.completed_at,
      reference: identification.reference,
      status: identification.status,
      method: "idnow",
    },
    person.id
  );

  res.status(204).send();
};

/*
 * Set customer screening values which are set by solarisbank
 * @see @link {https://docs.solarisbank.com/guides/get-started/digital-banking/onboard-person/#customer-due-diligence-cdd}
 */
export const setScreening = async (req, res) => {
  const {
    screening_progress,
    risk_classification_status,
    customer_vetting_status,
  } = req.body;

  const person = await findPerson((p) => p.email === req.params.email);

  log.info(`setScreening person:`, person);

  person.screening_progress = screening_progress;
  person.risk_classification_status = risk_classification_status;
  person.customer_vetting_status = customer_vetting_status;

  await savePerson(person);
  await triggerWebhook({
    type: PersonWebhookEvent.PERSON_CHANGED,
    payload: {},
    extraHeaders: { "solaris-entity-id": person.id },
  });
  res.status(204).send();
};

export const setIdentificationState = async (req, res) => {
  const { status, skipSettingScreeningValues } = req.body;
  const { method = "idnow" } = req.query;
  const { personId, identificationId } = req.params;
  const person = await getPerson(personId);
  const identification = person.identifications[identificationId];

  if (!identification) {
    return res.status(404).send("Couldnt find identification");
  }

  identification.status = status;
  // screening will not always be accepted.
  if (
    !(skipSettingScreeningValues === "true") &&
    [
      IdentificationStatus.SUCCESSFUL,
      IdentificationStatus.PENDING_SUCCESSFUL,
    ].includes(identification.status)
  ) {
    // TODO: assign these values manually from the backend tests and remove this
    person.screening_progress = ScreeningProgress.SCREENED_ACCEPTED;
    person.risk_classification_status = RiskClarificationStatus.RISK_ACCEPTED;
    person.customer_vetting_status = CustomerVettingStatus.RISK_ACCEPTED;
  }

  await savePerson(person);

  if (shouldMarkMobileNumberAsVerified(identification)) {
    const mobileNumber = await getMobileNumber(identification.person_id);
    if (mobileNumber) {
      mobileNumber.verified = true;
      await saveMobileNumber(identification.person_id, mobileNumber);
    }
  }

  await triggerIdentificationWebhook(
    {
      id: identification.id,
      url: identification.url,
      person_id: identification.person_id,
      completed_at: identification.completed_at,
      reference: identification.reference,
      method,
      status,
    },
    person.id
  );

  res.redirect(`/__BACKOFFICE__/person/${person.id}#identifications`);
};

export const processQueuedBookingHandler = async (req, res) => {
  const { personId, id } = req.params;

  await processQueuedBooking(personId, id);
  res.redirect("back");
};

export const processBusinessQueuedBookingHandler = async (req, res) => {
  const { businessId, id } = req.params;

  await processBusinessQueuedBooking(businessId, id);
  res.redirect("back");
};

const generateBookingFromStandingOrder = (standingOrder) => {
  return {
    ...standingOrder,
    id: generateID(),
    valuta_date: moment().format("YYYY-MM-DD"),
    booking_date: moment().format("YYYY-MM-DD"),
    booking_type: BookingType.SEPA_CREDIT_TRANSFER,
    amount: {
      value: -Math.abs(standingOrder.amount.value),
    },
  };
};

const generateBookingFromScheduledTransfer = (scheduledTransfer) => {
  return {
    ...scheduledTransfer,
    id: generateID(),
    valuta_date: moment().format("YYYY-MM-DD"),
    booking_date: moment().format("YYYY-MM-DD"),
    booking_type:
      scheduledTransfer.transfer_type === SCHEDULED_TRANSFER_TYPE.SCT
        ? BookingType.SEPA_CREDIT_TRANSFER
        : BookingType.SEPA_INSTANT_CREDIT_TRANSFER,
    amount: {
      value: -Math.abs(scheduledTransfer.amount.value),
      currency: scheduledTransfer.amount.currency,
    },
  };
};

/**
 * Processes either a normal booking or a Standing Order.
 * @param {string} personId
 * @param {number} id Booking ID
 * @param {Boolean} isStandingOrder (Optional) True if is of type standing order.
 */
export const processQueuedBooking = async (
  personId,
  id,
  isStandingOrder = false,
  isScheduledTransfer = false
) => {
  let person;
  let booking;
  const personLockKey = `redlock:${process.env.MOCKSOLARIS_REDIS_PREFIX}:person:${personId}`;
  await redlock.using([personLockKey], 5000, async (signal) => {
    if (signal.aborted) {
      throw signal.error;
    }
    person = await getPerson(personId);
    person.transactions = person.transactions || [];

    let bookings;
    bookings = isStandingOrder
      ? person.standingOrders || []
      : isScheduledTransfer
      ? person.account.scheduledTransfers || []
      : person.queuedBookings;

    if (id) {
      const findQueuedBooking = (queuedBooking) => queuedBooking.id === id;
      booking = bookings.find(findQueuedBooking);
      // Standing orders and scheduled transfers are not removed until cancelled or expired.
      if (!isStandingOrder && !isScheduledTransfer) {
        _.remove(bookings, findQueuedBooking);
      }
    } else {
      booking = bookings.shift();
    }

    if (isStandingOrder) {
      booking = generateBookingFromStandingOrder(booking);
    }

    if (isScheduledTransfer) {
      booking = generateBookingFromScheduledTransfer(booking);
    }

    const isDirectDebit = [
      BookingType.DIRECT_DEBIT,
      BookingType.SEPA_DIRECT_DEBIT,
    ].includes(booking.booking_type);

    const wouldOverdraw =
      person.account.available_balance.value < booking.amount.value;

    let directDebitReturn;
    let sepaDirectDebitReturn;

    if (isDirectDebit) {
      if (wouldOverdraw) {
        directDebitReturn = {
          ...booking,
          sender_iban: booking.recipient_iban,
          recipient_iban: booking.sender_iban,
          sender_name: booking.recipient_name,
          recipient_name: booking.sender_name,
          sender_bic: booking.recipient_bic,
          recipient_bic: booking.sender_bic,
          id: booking.id.split("-").reverse().join("-"),
          transaction_id: null,
          return_transaction_id: booking.transaction_id,
          booking_type: BookingType.SEPA_DIRECT_DEBIT_RETURN,
          amount: {
            value: booking.amount.value,
            unit: "cents",
            currency: "EUR",
          },
        };
      }

      // direct debits come with a negative value
      booking.amount.value = -Math.abs(booking.amount.value);
    }

    person.transactions.push(booking);
    if (directDebitReturn) {
      person.transactions.push(directDebitReturn);
      sepaDirectDebitReturn = createSepaDirectDebitReturn(
        person,
        directDebitReturn
      );
      await saveSepaDirectDebitReturn(sepaDirectDebitReturn);
    }

    await savePerson(person);
    await triggerBookingsWebhook(person, booking);

    if (sepaDirectDebitReturn) {
      await triggerSepaDirectDebitReturnWebhook(sepaDirectDebitReturn);
    }
  });
  return booking;
};

/**
 * Processes either a normal booking or a Standing Order.
 * @param {string} personId
 * @param {number} id Booking ID
 * @param {Boolean} isStandingOrder (Optional) True if is of type standing order.
 */
export const processBusinessQueuedBooking = async (
  businessId,
  id,
  isStandingOrder = false,
  isScheduledTransfer = false
) => {
  let business;
  let booking;
  const businessLockKey = `redlock:${process.env.MOCKSOLARIS_REDIS_PREFIX}:business:${businessId}`;
  await redlock.using([businessLockKey], 5000, async (signal) => {
    if (signal.aborted) {
      throw signal.error;
    }
    business = await getBusiness(businessId);
    business.transactions = business.transactions || [];

    let bookings;
    bookings = isStandingOrder
      ? business.standingOrders || []
      : isScheduledTransfer
      ? business.account.scheduledTransfers || []
      : business.queuedBookings;

    if (id) {
      const findQueuedBooking = (queuedBooking) => queuedBooking.id === id;
      booking = bookings.find(findQueuedBooking);
      // Standing orders and scheduled transfers are not removed until cancelled or expired.
      if (!isStandingOrder && !isScheduledTransfer) {
        _.remove(bookings, findQueuedBooking);
      }
    } else {
      booking = bookings.shift();
    }

    if (isStandingOrder) {
      booking = generateBookingFromStandingOrder(booking);
    }

    if (isScheduledTransfer) {
      booking = generateBookingFromScheduledTransfer(booking);
    }

    const isDirectDebit = [
      BookingType.DIRECT_DEBIT,
      BookingType.SEPA_DIRECT_DEBIT,
    ].includes(booking.booking_type);

    const wouldOverdraw =
      business.account.available_balance.value < booking.amount.value;

    let directDebitReturn;
    let sepaDirectDebitReturn;

    if (isDirectDebit) {
      if (wouldOverdraw) {
        directDebitReturn = {
          ...booking,
          sender_iban: booking.recipient_iban,
          recipient_iban: booking.sender_iban,
          sender_name: booking.recipient_name,
          recipient_name: booking.sender_name,
          sender_bic: booking.recipient_bic,
          recipient_bic: booking.sender_bic,
          id: booking.id.split("-").reverse().join("-"),
          transaction_id: null,
          return_transaction_id: booking.transaction_id,
          booking_type: BookingType.SEPA_DIRECT_DEBIT_RETURN,
          amount: {
            value: booking.amount.value,
            unit: "cents",
            currency: "EUR",
          },
        };
      }

      // direct debits come with a negative value
      booking.amount.value = -Math.abs(booking.amount.value);
    }

    business.transactions.push(booking);
    if (directDebitReturn) {
      business.transactions.push(directDebitReturn);
      sepaDirectDebitReturn = createSepaDirectDebitReturn(
        business,
        directDebitReturn
      );
      await saveSepaDirectDebitReturn(sepaDirectDebitReturn);
    }

    await saveBusiness(business);
    await triggerBookingsWebhook(business, booking);

    if (sepaDirectDebitReturn) {
      await triggerSepaDirectDebitReturnWebhook(sepaDirectDebitReturn);
    }
  });
  return booking;
};

export const generateBookingForPerson = (bookingData) => {
  const {
    person,
    purpose,
    amount,
    senderName,
    endToEndId,
    bookingType,
    iban,
    transactionId,
    bookingDate,
    valutaDate,
    status,
  } = bookingData;

  const recipientName = `${person.salutation} ${person.first_name} ${person.last_name}`;
  const recipientIBAN = person.account.iban;
  const recipientBIC = person.account.bic;

  const senderIBAN = iban || "ES3183888553310516236778";
  const senderBIC = process.env.SOLARIS_BIC;
  const today = moment().format("YYYY-MM-DD");

  return {
    id: generateID(),
    amount: { value: parseInt(amount, 10) },
    valuta_date: valutaDate ? moment(valutaDate).format("YYYY-MM-DD") : today,
    description: purpose,
    booking_date: bookingDate
      ? moment(bookingDate).format("YYYY-MM-DD")
      : today,
    name: `mocksolaris-transaction-${purpose}`,
    recipient_bic: recipientBIC,
    recipient_iban: recipientIBAN,
    recipient_name: recipientName,
    sender_bic: senderBIC,
    sender_iban: senderIBAN,
    sender_name: senderName || "mocksolaris",
    end_to_end_id: endToEndId,
    booking_type: bookingType,
    transaction_id: transactionId || generateID(),
    return_transaction_id: null,
    status,
  };
};

export const generateBookingForBusiness = (bookingData) => {
  const {
    business,
    purpose,
    amount,
    senderName,
    endToEndId,
    bookingType,
    iban,
    transactionId,
    bookingDate,
    valutaDate,
    status,
  } = bookingData;

  const recipientName = business.name;
  const recipientIBAN = business.account.iban;
  const recipientBIC = business.account.bic;

  const senderIBAN = iban || "ES3183888553310516236778";
  const senderBIC = process.env.SOLARIS_BIC;
  const today = moment().format("YYYY-MM-DD");

  return {
    id: generateID(),
    amount: { value: parseInt(amount, 10) },
    valuta_date: valutaDate ? moment(valutaDate).format("YYYY-MM-DD") : today,
    description: purpose,
    booking_date: bookingDate
      ? moment(bookingDate).format("YYYY-MM-DD")
      : today,
    name: `mocksolaris-transaction-${purpose}`,
    recipient_bic: recipientBIC,
    recipient_iban: recipientIBAN,
    recipient_name: recipientName,
    sender_bic: senderBIC,
    sender_iban: senderIBAN,
    sender_name: senderName || "mocksolaris",
    end_to_end_id: endToEndId,
    booking_type: bookingType,
    transaction_id: transactionId || generateID(),
    return_transaction_id: null,
    status,
  };
};

export const queueBookingRequestHandler = async (req, res) => {
  const { personId } = req.params;

  log.info(
    "queueBookingRequestHandler()",
    "req.body",
    JSON.stringify(req.body),
    "req.params",
    JSON.stringify(req.params)
  );

  let { amount, purpose, senderName } = req.body;
  const {
    endToEndId,
    hasFutureValutaDate,
    bookingType,
    iban,
    transactionId,
    bookingDate,
    valutaDate,
    status,
  } = req.body;

  senderName = senderName || "mocksolaris";
  purpose = purpose || "";
  amount = amount ? parseInt(amount, 10) : Math.round(Math.random() * 10000);
  let queuedBooking;

  /**
   * Hint: This is a reference to the lock and not to the actual data
   * we can't use the original key here and we prepend some string
   */
  const personKey = `redlock:${process.env.MOCKSOLARIS_REDIS_PREFIX}:person:${personId}`;
  await redlock.using([personKey], 5000, async (signal) => {
    // Make sure any attempted lock extension has not failed.
    if (signal.aborted) {
      throw signal.error;
    }

    const person = await getPerson(personId);

    queuedBooking = generateBookingForPerson({
      person,
      purpose,
      amount,
      senderName,
      endToEndId,
      hasFutureValutaDate,
      bookingType,
      iban,
      transactionId,
      bookingDate,
      valutaDate,
      status,
    });

    person.queuedBookings.push(queuedBooking);

    await savePerson(person);
  });

  if (shouldReturnJSON(req)) {
    res.status(201).send(queuedBooking);
  } else {
    res.redirect("back");
  }
};

export const queueBusinessBookingRequestHandler = async (req, res) => {
  const { businessId } = req.params;

  log.info(
    "queueBookingRequestHandler()",
    "req.body",
    JSON.stringify(req.body),
    "req.params",
    JSON.stringify(req.params)
  );

  let { amount, purpose, senderName } = req.body;
  const {
    endToEndId,
    hasFutureValutaDate,
    bookingType,
    iban,
    transactionId,
    bookingDate,
    valutaDate,
    status,
  } = req.body;

  senderName = senderName || "mocksolaris";
  purpose = purpose || "";
  amount = amount ? parseInt(amount, 10) : Math.round(Math.random() * 10000);
  let queuedBooking;

  /**
   * Hint: This is a reference to the lock and not to the actual data
   * we can't use the original key here and we prepend some string
   */
  const businessKey = `redlock:${process.env.MOCKSOLARIS_REDIS_PREFIX}:business:${businessId}`;
  await redlock.using([businessKey], 5000, async (signal) => {
    // Make sure any attempted lock extension has not failed.
    if (signal.aborted) {
      throw signal.error;
    }

    const business = await getBusiness(businessId);
    business.queuedBookings = business.queuedBookings || [];

    queuedBooking = generateBookingForBusiness({
      business,
      purpose,
      amount,
      senderName,
      endToEndId,
      hasFutureValutaDate,
      bookingType,
      iban,
      transactionId,
      bookingDate,
      valutaDate,
      status,
    });

    business.queuedBookings.push(queuedBooking);

    await saveBusiness(business);
  });

  if (shouldReturnJSON(req)) {
    res.status(201).send(queuedBooking);
  } else {
    res.redirect("back");
  }
};

export const createDirectDebitReturnHandler = async (req, res) => {
  const { personId, id } = req.params;

  await createDirectDebitReturn(personId, id);
  res.redirect("back");
};

export const createBusinessDirectDebitReturnHandler = async (req, res) => {
  const { businessId, id } = req.params;

  await createDirectDebitReturn(businessId, id);
  res.redirect("back");
};

export const createDirectDebitReturn = async (personId, id) => {
  const person = await getPerson(personId);
  const directDebit = person.transactions.find(
    (transaction) => transaction.id === id
  );
  const directDebitReturnId = directDebit.id.split("-").reverse().join("-");

  if (
    person.transactions.some(
      (transaction) =>
        transaction.id === directDebitReturnId &&
        transaction.booking_type === BookingType.SEPA_DIRECT_DEBIT_RETURN
    )
  ) {
    throw new Error("Direct debit return already exists");
  }

  const today = moment().format("YYYY-MM-DD");

  const directDebitReturn = {
    ...directDebit,
    sender_iban: directDebit.recipient_iban,
    recipient_iban: directDebit.sender_iban,
    sender_name: directDebit.recipient_name,
    recipient_name: directDebit.sender_name,
    sender_bic: directDebit.recipient_bic,
    recipient_bic: directDebit.sender_bic,
    id: directDebitReturnId,
    transaction_id: null,
    return_transaction_id: directDebit.transaction_id,
    booking_type: BookingType.SEPA_DIRECT_DEBIT_RETURN,
    amount: {
      value: -directDebit.amount.value,
      unit: "cents",
      currency: "EUR",
    },
    booking_date: today,
    valuta_date: today,
  };

  person.transactions.push(directDebitReturn);

  await savePerson(person);

  const sepaDirectDebitReturn = createSepaDirectDebitReturn(
    person,
    directDebitReturn
  );
  await saveSepaDirectDebitReturn(sepaDirectDebitReturn);
  await triggerSepaDirectDebitReturnWebhook(sepaDirectDebitReturn);
};

export const createBusinessDirectDebitReturn = async (businessId, id) => {
  const business = await getBusiness(businessId);
  const directDebit = business.transactions.find(
    (transaction) => transaction.id === id
  );
  const directDebitReturnId = directDebit.id.split("-").reverse().join("-");

  if (
    business.transactions.some(
      (transaction) =>
        transaction.id === directDebitReturnId &&
        transaction.booking_type === BookingType.SEPA_DIRECT_DEBIT_RETURN
    )
  ) {
    throw new Error("Direct debit return already exists");
  }

  const today = moment().format("YYYY-MM-DD");

  const directDebitReturn = {
    ...directDebit,
    sender_iban: directDebit.recipient_iban,
    recipient_iban: directDebit.sender_iban,
    sender_name: directDebit.recipient_name,
    recipient_name: directDebit.sender_name,
    sender_bic: directDebit.recipient_bic,
    recipient_bic: directDebit.sender_bic,
    id: directDebitReturnId,
    transaction_id: null,
    return_transaction_id: directDebit.transaction_id,
    booking_type: BookingType.SEPA_DIRECT_DEBIT_RETURN,
    amount: {
      value: -directDebit.amount.value,
      unit: "cents",
      currency: "EUR",
    },
    booking_date: today,
    valuta_date: today,
  };

  business.transactions.push(directDebitReturn);

  await saveBusiness(business);

  const sepaDirectDebitReturn = createSepaDirectDebitReturn(
    business,
    directDebitReturn
  );
  await saveSepaDirectDebitReturn(sepaDirectDebitReturn);
  await triggerSepaDirectDebitReturnWebhook(sepaDirectDebitReturn);
};

export const updateAccountLockingStatus = async (personId, lockingStatus) => {
  const person = await getPerson(personId);

  person.account = person.account || {};

  const previousLockingStatus = person.account.locking_status;

  person.account = {
    ...person.account,
    locking_status: lockingStatus,
  };

  await savePerson(person);

  if (lockingStatus !== previousLockingStatus) {
    await triggerAccountBlockWebhook(person);
  }
};

export const updateAccountLockingStatusHandler = async (req, res) => {
  await updateAccountLockingStatus(req.params.personId, req.body.lockingStatus);
  res.redirect("back");
};

const changeCardStatusAllowed = async (personId, cardId, newCardStatus) => {
  const cardData = await getCardData(cardId);

  const {
    card: { status: currentCardStatus, type },
  } = cardData;

  if (
    type.includes("VIRTUAL") &&
    newCardStatus === CardStatus.ACTIVE &&
    [CardStatus.INACTIVE, CardStatus.PROCESSING].includes(currentCardStatus)
  ) {
    return;
  }

  if (
    newCardStatus === CardStatus.INACTIVE &&
    currentCardStatus !== CardStatus.PROCESSING
  ) {
    throw new Error(`Allowed to change only from PROCESSING status`);
  }

  if (
    newCardStatus === CardStatus.ACTIVE &&
    [
      CardStatus.INACTIVE,
      CardStatus.PROCESSING,
      CardStatus.CLOSED,
      CardStatus.CLOSED_BY_SOLARIS,
    ].includes(cardData.card.status)
  ) {
    throw new Error(
      `Can't change card status to active from current status ${cardData.card.status}`
    );
  }
};

export const changeCardStatusHandler = async (req, res) => {
  const { personId, accountId, cardId, status } = req.body;

  await changeCardStatusAllowed(personId, cardId, status);
  await changeCardStatus({ personId, accountId }, cardId, status);

  res.redirect("back");
};

export const createReservationHandler = async (req, res) => {
  const { person_id: personId } = req.params;
  const {
    cardId,
    amount,
    currency,
    type,
    recipient,
    declineReason,
    posEntryMode,
    merchantCategoryCode,
  } = req.body;

  if (!personId) {
    throw new Error("You have to provide personId");
  }

  if (!cardId) {
    throw new Error("You have to provide cardId");
  }

  const payload = {
    personId,
    cardId,
    amount,
    currency,
    type,
    recipient,
    declineReason,
    posEntryMode,
    merchantCategoryCode,
  };

  const reservation = await (type === TransactionType.CREDIT_PRESENTMENT
    ? createCreditPresentment(payload)
    : createReservation(payload));

  if (shouldReturnJSON(req)) {
    res.status(201).send(reservation);
  } else {
    res.redirect("back");
  }
};

export const updateReservationHandler = async (req, res) => {
  const { person_id: personId, id: reservationId } = req.params;
  const { action, increaseAmount } = req.body;

  if (!personId) {
    throw new Error("You have to provide personId");
  }

  if (!reservationId) {
    throw new Error("You have to provide reservationId");
  }

  await updateReservation({
    personId,
    reservationId,
    action,
    increaseAmount,
  });

  res.redirect("back");
};

export const changeOverdraftApplicationStatusHandler = async (req, res) => {
  const { personId, applicationId, status } = req.body;

  if (status === "interest_rate_changed") {
    await changeFreelancerOverdraftInterestRate({ personId, applicationId });
  } else {
    await changeOverdraftApplicationStatus({ personId, applicationId, status });
  }

  res.redirect("back");
};

export const issueInterestAccruedBookingHandler = async (req, res) => {
  const { person_id: personId } = req.params;

  await issueInterestAccruedBooking({ personId });

  res.redirect("back");
};

export const saveTaxIdentificationsHandler = async (req, res) => {
  if (!Array.isArray(req.body)) {
    res
      .status(400)
      .send({ message: "body needs to be an array of tax identifications" });
    return;
  }

  await saveTaxIdentifications(req.params.personId, req.body);
  res.status(201).send();
};

export const createMaps = async (req, res) => {
  const saveDevices = async () => {
    const devices = await _getAllDevices();
    log.info(`Found ${devices.length} devices`);

    let savedDevices = 0;
    for (const device of devices) {
      savedDevices += await saveDeviceIdToPersonId(device.id, device.person_id);
    }

    log.info(`Saved ${savedDevices} deviceIds to personIds`);
  };

  const saveAccounts = async () => {
    const persons = await _getPersons();
    log.info(`Found ${persons.length} persons`);

    let savedAccounts = 0;
    for (const person of persons) {
      if (person.account?.id) {
        await saveAccountToEntity(person.account, person.id);
        savedAccounts++;
      }
    }

    log.info(`Saved ${savedAccounts} accountIds for personIds`);
  };

  const sortPersons = async () => {
    const persons = await _getPersons();
    log.info(`Found ${persons.length} persons`);

    let sortedPersons = 0;
    for (const person of persons) {
      await storePersonInSortedSet(person);
      sortedPersons++;
    }

    log.info(`Sorted ${sortedPersons} persons`);
  };

  if (req.body.devices) {
    await saveDevices();
  }

  if (req.body.accounts) {
    await saveAccounts();
  }

  if (req.body.sortPersons) {
    await sortPersons();
  }

  res.status(201).send();
};

export const deleteDeviceRequestHandler = async (
  req: Request,
  res: Response
) => {
  const { person_id: personId, device_id: deviceId } = req.params;

  await deleteDevice(deviceId, personId);
  res.redirect("back");
};

const BACKOFFICE_DELIVERY_EVENT_TYPES = ["DISPATCHED", "DELIVERED"];

const sendActivationChallengeNotFound = (res: Response, id: string) =>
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

export const orderActivationLetterHandler = async (
  req: Request,
  res: Response
) => {
  try {
    await createActivationChallenge({
      personId: req.params.person_id,
      origin: "WEBUI",
      invalidateExistingCode: true,
    });
  } catch (error) {
    if (error instanceof ActivationChallengeConflictError) {
      return res
        .status(409)
        .send(solarisError(409, error.code, "Conflict", error.code));
    }
    throw error;
  }

  return res.redirect("back");
};

export const addActivationDeliveryEventHandler = async (
  req: Request,
  res: Response
) => {
  const { id } = req.params;
  const { type } = req.body;

  if (!BACKOFFICE_DELIVERY_EVENT_TYPES.includes(type)) {
    return res
      .status(400)
      .send(
        solarisError(
          400,
          "validation_error",
          "Validation Error",
          `type "${type}" is not supported`
        )
      );
  }

  const challenge = await addDeliveryEvent(id, {
    type,
    provider: "DEUTSCHE POST",
    timestamp: new Date().toISOString(),
  });

  if (!challenge) {
    return sendActivationChallengeNotFound(res, id);
  }

  return res.redirect("back");
};

export const expireActivationChallengeHandler = async (
  req: Request,
  res: Response
) => {
  const { id } = req.params;
  const challenge = await expireActivationChallenge(id);

  if (!challenge) {
    return sendActivationChallengeNotFound(res, id);
  }

  return res.redirect("back");
};

export const listActivationChallengesHandler = async (
  req: Request,
  res: Response
) => {
  res.send(await getActivationChallengesByPersonId(req.params.id));
};

export const changeBusinessIdentificationStatusHandler = async (req, res) => {
  const { businessId, identificationId, status } = req.body;

  await changeBusinessIdentificationStatus(
    businessId,
    identificationId,
    status
  );

  res.redirect("back");
};

export const addBusinessMissingInformationHandler = async (req, res) => {
  const { businessId, identificationId, complianceQuestions, documents } =
    req.body;

  await addBusinessMissingInformation(
    businessId,
    identificationId,
    complianceQuestions,
    documents
  );

  res.redirect("back");
};

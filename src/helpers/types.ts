import e from "express";
import { STANDING_ORDER_PAYMENT_FREQUENCY } from "../routes/standingOrders";

export enum ReservationType {
  CARD_AUTHORIZATION = "CARD_AUTHORIZATION",
}

export enum ReservationStatus {
  OPEN = "OPEN",
  RESOLVED = "RESOLVED",
  ROLLBACK = "ROLLBACK",
  EXPIRED = "EXPIRED",
}

export enum TransactionType {
  PURCHASE = "PURCHASE",
  CASH_ATM = "CASH_ATM",
  CASH_MANUAL = "CASH_MANUAL",
  CREDIT_PRESENTMENT = "CREDIT_PRESENTMENT",
  CASH_ATM_REVERSAL = "CASH_ATM_REVERSAL",
  CASH_MANUAL_REVERSAL = "CASH_MANUAL_REVERSAL",
  PURCHASE_REVERSAL = "PURCHASE_REVERSAL",
  OCT = "OCT",
  FORCE_POST_TRANSACTION = "FORCE_POST_TRANSACTION",
  DEBIT_PRESENTMENT = "DEBIT_PRESENTMENT",
  DISPUTE_TRANSACTION = "DISPUTE_TRANSACTION",
  AFT = "AFT",
}

export enum CardType {
  VIRTUAL_VISA_BUSINESS_DEBIT = "VIRTUAL_VISA_BUSINESS_DEBIT",
  VISA_BUSINESS_DEBIT = "VISA_BUSINESS_DEBIT",
  VISA_BUSINESS_DEBIT_2 = "VISA_BUSINESS_DEBIT_2",
  VISA_BUSINESS_DEBIT_BLACK = "VISA_BUSINESS_DEBIT_BLACK",
  MASTERCARD_BUSINESS_DEBIT = "MASTERCARD_BUSINESS_DEBIT",
  VIRTUAL_MASTERCARD_BUSINESS_DEBIT = "VIRTUAL_MASTERCARD_BUSINESS_DEBIT",
  VIRTUAL_VISA_FREELANCE_DEBIT = "VIRTUAL_VISA_FREELANCE_DEBIT",
}

export enum CardStatus {
  PROCESSING = "PROCESSING",
  INACTIVE = "INACTIVE",
  ACTIVE = "ACTIVE",
  BLOCKED = "BLOCKED",
  BLOCKED_BY_SOLARIS = "BLOCKED_BY_SOLARIS",
  ACTIVATION_BLOCKED_BY_SOLARIS = "ACTIVATION_BLOCKED_BY_SOLARIS",
  CLOSED = "CLOSED",
  CLOSED_BY_SOLARIS = "CLOSED_BY_SOLARIS",
}

export enum ProvisioningTokenStatus {
  ACTIVE = "ACTIVE",
  INACTIVE = "INACTIVE",
  DEACTIVATED = "DEACTIVATED",
  SUSPENDED = "SUSPENDED",
}

export type ProvisioningTokenStatusChangePayload = {
  card_id: string;
  token_reference_id: string;
  client_wallet_account_id: string;
  wallet_type?: string;
  token_status?: ProvisioningTokenStatus;
  event_type?: string;
  message_reason?: string;
};

export enum ActionType {
  RESOLVE = "RESOLVE",
  BOOK = "BOOK",
  EXPIRE = "EXPIRE",
}

export enum FxRate {
  EUR = 1.0,
  USD = 0.904697,
}

export type Card = {
  id: string;
  type: CardType;
  status: CardStatus;
  expiration_date: string | null;
  person_id: string;
  account_id: string;
  business_id: string | null;
  new_card_ordered: boolean;
  representation: {
    line_1: string;
    formatted_expiration_date: string;
    masked_pan: string;
  };
};

export type CardDetails = {
  pin: string;
  reference: string;
  cardNumber: string;
  cvv: string;
  walletPayload?: string;
  encrypted_pass_data?: string;
  ephemeral_public_key?: string;
  activation_data?: string;
};

export type AccountSnapshot = {
  status: string;
  provider: string;
  id: string;
  iban: string;
  account_id: string;
};

export enum Scope {
  CARD = "CARD",
}

export enum Origin {
  SOLARISBANK = "SOLARISBANK",
}

export type CardSpendingLimitControl = {
  id: string;
  scope: Scope;
  scope_id: string;
  origin: Origin;
  idempotency_key: string;
  limit: CardSpendingLimit;
};

export type CardData = {
  card: Card;
  cardDetails: CardDetails;
  provisioningToken?: ProvisioningTokenStatusChangePayload;
  controls: CardSpendingLimitControl[];
};

export enum AccountStatus {
  ACTIVE = "ACTIVE",
  INACTIVE = "INACTIVE",
}

export enum LockingStatus {
  NO_BLOCK = "NO_BLOCK",
  CREDIT_BLOCK = "CREDIT_BLOCK",
  DEBIT_BLOCK = "DEBIT_BLOCK",
  BLOCK = "BLOCK",
}

export type MockAccount = {
  id: string;
  cards: CardData[];
  reservations: Reservation[];
  fraudReservations: Reservation[];
  pendingReservation: Reservation;
  snapshot?: AccountSnapshot;
  overdraftApplications?: OverdraftApplication[];
  overdraft?: Overdraft;
  overdraftInterest?: number;
  balance: Amount;
  account_limit?: Amount;
  locking_status: string;
  iban: string;
  available_balance?: Amount;
  bic: string;
  type: string;
  person_id: string;
  seizure_protection?: Record<string, unknown>;
  // contains transactions for subaccounts
  transactions?: Booking[];
  // for e2e testing purposes, to set balance to a specific value
  mockBalanceValue?: number;
  status: AccountStatus;
  scheduledTransfers?: ScheduledTransfer[];
  unconfirmedScheduledTransfers?: {
    scheduledTransfer: ScheduledTransfer;
    changeRequestId: string;
  }[];
};

export type BillingAccount = {
  id: string;
  iban: string;
  bic: string;
  type: string;
  person_id: string;
  balance: Amount;
  available_balance: Amount;
  locking_status: string;
};

export enum TimedOrderStatus {
  CREATED = "CREATED",
  AUTHORIZATION_REQUIRED = "AUTHORIZATION_REQUIRED",
  CONFIRMATION_REQUIRED = "CONFIRMATION_REQUIRED",
  EXECUTED = "EXECUTED",
  FAILED = "FAILED",
  SCHEDULED = "SCHEDULED",
  CANCELED = "CANCELED",
}

export type TimedOrder = {
  id: string;
  execute_at: string;
  executed_at: string | null;
  status: string;
  scheduled_transaction: {
    id: string;
    status: TimedOrderStatus;
    reference: string;
    description: string;
    recipient_iban: string;
    recipient_name: string;
    recipient_bic: string;
    end_to_end_id: string;
    batch_id: string | null;
    created_at: string;
    amount: Amount;
  };
};

export type MockChangeRequest = {
  id?: string;
  status?: ChangeRequestStatus;
  cardId?: string;
  pin?: string;
  changeRequestId?: string;
  businessId?: string;
  accountId?: string;
  token?: string;
  declineChangeRequestId?: string;
  authenticateChangeRequestId?: string;
  method?: string;
  createdAt: string;
  delta?: Record<string, unknown>;
  transfer?: Record<string, any>;
  timedOrder?: TimedOrder;
  instantCreditTransfer?: InstantCreditTransfer;
};

export enum SCHEDULED_TRANSFER_STATUS {
  AUTHORIZATION_REQUIRED = "AUTHORIZATION_REQUIRED",
  ACTIVE = "ACTIVE",
  CONCLUDED = "CONCLUDED",
  CANCELED = "CANCELED",
}

export enum SCHEDULED_TRANSFER_TYPE {
  SCT = "SCT",
  SCT_INSTANT = "SCT_INSTANT",
}

export enum EXECUTION_SCHEDULE {
  WEEKLY = "WEEKLY",
  EVERY_TWO_WEEKS = "EVERY_TWO_WEEKS",
  MONTHLY = "MONTHLY",
  QUARTERLY = "QUARTERLY",
  EVERY_SIX_MONTHS = "EVERY_SIX_MONTHS",
  YEARLY = "ANNUALLY",
  "ONE-TIME" = "ONE-TIME",
}

export interface ScheduledTransferAmount {
  value: number;
  currency: string;
}

export interface ScheduledTransfer {
  id: string;
  account_id: string;
  status: SCHEDULED_TRANSFER_STATUS;
  transfer_type: SCHEDULED_TRANSFER_TYPE;
  creditor_iban: string;
  creditor_name: string;
  creditor_bic?: string;
  amount: ScheduledTransferAmount;
  description?: string;
  active_from: string;
  active_to: string;
  execution_schedule: EXECUTION_SCHEDULE;
  end_to_end_id: string;
  next_execution_date: string;
  authorizer_id: string;
  verification_of_payee_id: string;
  created_at: string;
  updated_at: string;
}

export interface StandingOrder {
  id: string;
  amount: Amount;
  reference: string;
  next_occurrence?: string;
  status: string;
  last_execution_date?: string;
  reoccurrence?: STANDING_ORDER_PAYMENT_FREQUENCY;
}

export interface InstantCreditTransfer {
  id: string;
  amount: Amount;
  creditor_iban: string;
  creditor_name: string;
  description?: string;
  idempotency_key?: string;
  end_to_end_id?: string;
  initiator_reference?: string;
  valuta_date: string;
  status: InstantCreditTransferStatus;
}

export enum InstantCreditTransferStatus {
  INITIATED = "INITIATED",
  RESERVED = "RESERVED",
  READY_FOR_CLEARING = "READY_FOR_CLEARING",
  CLEARED = "CLEARED",
}

export type PostboxItem = {
  id: string;
};

export type MockPerson = {
  id: string;
  email: string;
  createdAt: string;
  fraudCases?: FraudCase[];
  account?: MockAccount;
  // list of subaccounts
  accounts?: MockAccount[];
  transactions: Booking[];
  changeRequest?: MockChangeRequest;
  origin?: string;
  queuedBookings?: Record<string, unknown>[];
  seizure?: Record<string, unknown>;
  postboxItems?: PostboxItem[];
  billing_account?: BillingAccount;
  identifications?: Record<string, unknown>;
  timedOrders?: TimedOrder[];
  instantCreditTransfers?: InstantCreditTransfer[];
  stripeCustomerId?: string;
  first_name: string;
  last_name: string;
  salutation?: string;
  birth_date?: string;
  birth_city?: string;
  nationality?: string;
  employment_status?: string;
  birth_country?: string;
  address?: {
    line_1: string;
    postal_code: string;
    city: string;
    country: string;
  };
  fatca_relevant?: boolean;
  mobile_number?: string;
  screening_progress?: ScreeningProgress;
  risk_classification_status?: RiskClarificationStatus;
  customer_vetting_status?: CustomerVettingStatus;
  accountOpeningRequests?: AccountOpeningRequest[];
  questionSet?: QuestionSet;
  language?: string;
  businessId?: string;
};

export type MockCreatePerson = {
  email: string;
  fraudCases?: FraudCase[];
  account?: MockAccount;
  changeRequest?: MockChangeRequest;
  origin?: string;
  seizure?: Record<string, unknown>;
  postboxItems?: PostboxItem[];
  billing_account?: BillingAccount;
};

export enum BusinessIdentificationStatus {
  CREATED = "created",
  PENDING = "pending",
  SUCCESSFUL = "successful",
  FAILED = "failed",
  EXPIRED = "expired",
}

export enum LegalIdentificationStatus {
  CREATED = "created",
  INFORMATION_REQUIRED = "information_required",
  BLOCKED_INTERNALY = "blocked_internally",
  SUCCESSFUL = "successful",
  FAILED = "failed",
  EXPIRED = "expired",
  PENDING = "pending",
}

export type LegalRepresentativeIdentification = {
  id: string;
  reference: string;
  url: string;
  status: IdentificationStatus;
  completed_at: string;
  method: string;
  language: string;
};

export type LegalRepresentativeIdentificationResponse = {
  person_id: string;
  identifications: LegalRepresentativeIdentification[];
};

export enum BusinessDocumentType {
  PROOF_OF_ADDRESS = "PROOF_OF_ADDRESS",
  FOUNDATION_DOCUMENT = "FOUNDATION_DOCUMENT",
  SHAREHOLDERS_LIST = "SHAREHOLDERS_LIST",
  REGISTER_EXTRACT = "REGISTER_EXTRACT",
  VAT_CERTIFICATE = "VAT_CERTIFICATE",
}

export const COMPLIANCE_QUESTIONS = "COMPLIANCE_QUESTIONS";

export type BusinessIdentification = {
  id: string;
  business_id: string;
  method: string;
  reference: string;
  status: BusinessIdentificationStatus;
  completed_at?: string;
  legal_identification_status: LegalIdentificationStatus;
  legal_identification_reason?: string;
  legal_identification_missing_information_details?: string;
  legal_representatives: LegalRepresentativeIdentificationResponse[];
  legal_identification_missing_information: string[];
  meta?: {
    complianceQuestions?: ComplianceQuestion[];
  };
};

export interface ComplianceQuestion {
  question_id: string;
  question_text: string;
  legal_identification_id: string;
  business_identification_id: string;
  business_id: string;
  asked_at: string;
  answer_id: string | null;
  answer_text: string | null;
  answered_at: string | null;
}

export enum LegalRepresentativeType {
  PERSON = "Person",
  BUSINESS = "Business",
}

export enum LegalRepresentativeRepresentationType {
  ALONE = "ALONE",
  JOINT = "JOINT",
  OTHER = "OTHER",
  AUTHORIZED_PERSON = "AUTHORIZED_PERSON",
}

export type LegalRepresentative = {
  id: string;
  legal_representative_id: string;
  legal_representative_type: LegalRepresentativeType;
  valid_until: string;
  power_of_attorney_confirmed_at: string;
  type_of_representation: LegalRepresentativeRepresentationType;
  business_id: string;
};

export type AuthorizedPerson = {
  id: string;
  authorized_person_id: string;
  valid_from: string;
  valid_until: string;
};

export enum ReasonNoDescription {
  NOT_ASSIGNED_YET = "NOT_ASSIGNED_YET",
  NOT_ASSIGNED_BY_COUNTRY = "NOT_ASSIGNED_BY_COUNTRY",
  OTHER = "OTHER",
}

export interface TaxIdentification {
  id?: string;
  number: string;
  country: string;
  primary: boolean;
  reason_no_tin: string;
  reason_description: ReasonNoDescription;
  valid_until: string;
}

export type MockBusiness = {
  id: string;
  name: string;
  account?: MockAccount;
  // list of subaccounts
  accounts?: MockAccount[];
  transactions?: Booking[];
  origin?: string;
  sector?: string;
  industry?: string;
  industry_key?: string;
  nace_code?: string;
  legal_form?: string;
  foundation_date?: string;
  address?: {
    line_1: string;
    line_2: string;
    postal_code: string;
    city: string;
    state: string;
    country: string;
  };
  tax_information?: {
    tax_country: string;
    tax_confirmation: string;
    registration_number: string;
    registration_issuer: string;
  };
  fatca_relevant?: boolean;
  fatca_crs_confirmed_at?: string;
  crs_company_type?: string;
  balance_sheet_total?: number;
  number_employees?: number;
  registration_type?: string;
  registration_district?: string;
  business_purpose?: string;
  terms_conditions_signed_at?: string;
  branch?: string;
  international_operativity_expectation?: string[];
  vat_number?: string;
  purpose_of_account_opening?: string;
  source_of_funds?: string;
  expected_annual_revenue?: string;
  expected_annual_incoming_funds?: string;
  company_status?: string;
  screening_progress?: ScreeningProgress;
  risk_classification_status?: RiskClarificationStatus;
  customer_vetting_status?: CustomerVettingStatus;
  createdAt: string;
  beneficialOwners?: BeneficialOwner[];
  legalRepresentatives?: LegalRepresentative[];
  accountOpeningRequests?: AccountOpeningRequest[];
  identifications?: BusinessIdentification[];
  authorizedPersons?: AuthorizedPerson[];
  meta?: {
    email?: string;
  };
  taxIdentifications: TaxIdentification[];
  queuedBookings?: Record<string, unknown>[];
  bankStatements?: Record<string, unknown>[];
  timedOrders?: TimedOrder[];
};

export type MockCreateBusiness = {
  name: string;
  account?: MockAccount;
  origin?: string;
  address?: {
    line_1: string;
    line_2: string;
    postal_code: string;
    city: string;
    state: string;
    country: string;
  };
};

export type FraudCase = {
  id: string;
  reservationId: string;
  cardId: string;
  reservationExpiresAt: number;
};

export type SolarisAPIErrorData = {
  id: string;
  status: number;
  code: string;
  title: string;
  detail: string;
  source: {
    field: string;
    message: string;
  };
};

export type CreateCardData = {
  pin?: string;
  type: CardType;
  business_id?: string;
  reference: string;
  line_1: string;
};

export enum CardSpendingLimitType {
  TRANSACTION_TYPE = "TRANSACTION_TYPE",
}

export enum CardSpendingLimitPeriod {
  DAILY = "DAILY",
  MONTHLY = "MONTHLY",
}

export enum DimensionType {
  PURCHASE = "PURCHASE",
  ATM_WITHDRAWAL = "ATM_WITHDRAWAL",
}

export type CardSpendingLimit = {
  type: CardSpendingLimitType;
  dimension: DimensionType[];
  period: CardSpendingLimitPeriod;
  amount?: number;
  count?: number;
};

export type ReplaceCardData = {
  pin?: string;
  line_1?: string;
};

export enum CaseResolution {
  PENDING = "PENDING",
  CONFIRMED = "CONFIRMED",
  WHITELISTED = "WHITELISTED",
  TIMED_OUT = "TIMED_OUT",
  TIMEOUT = "TIMEOUT",
}

export enum TransactionWebhookEvent {
  "BOOKING" = "BOOKING",
  "SEPA_SCHEDULED_TRANSACTION" = "SEPA_SCHEDULED_TRANSACTION",
  "SEPA_TIMED_ORDER" = "SEPA_TIMED_ORDER",
  "SEPA_DIRECT_DEBIT_RETURN" = "SEPA_DIRECT_DEBIT_RETURN",
  "SCHEDULED_TRANSFER_STATUS_CHANGED" = "SCHEDULED_TRANSFER_STATUS_CHANGED",
  "SEPA_CREDIT_TRANSACTION_DECLINED" = "SEPA_CREDIT_TRANSACTION_DECLINED",
}

export enum PersonWebhookEvent {
  "IDENTIFICATION" = "IDENTIFICATION",
  "PERSON_SEIZURE_CREATED" = "PERSON_SEIZURE_CREATED",
  "PERSON_SEIZURE_DELETED" = "PERSON_SEIZURE_DELETED",
  "PERSON_SEIZURE_FULFILLED" = "PERSON_SEIZURE_FULFILLED",
  "PERSON_DELETED" = "PERSON_DELETED",
  "PERSON_CHANGED" = "PERSON_CHANGED",
  "ACCOUNT_OPENING_REQUEST" = "ACCOUNT_OPENING_REQUEST",
  QUESTIONS_REQUIRE_RESPONSE = "QUESTIONS_REQUIRE_RESPONSE",
}

export enum BusinessWebhookEvent {
  "BUSINESS_DELETED" = "BUSINESS_DELETED",
  "BUSINESS_CHANGED" = "BUSINESS_CHANGED",
  "BUSINESS_IDENTIFICATION" = "BUSINESS_IDENTIFICATION",
}

export enum AccountWebhookEvent {
  "ACCOUNT_BLOCK" = "ACCOUNT_BLOCK",
  "ACCOUNT_CLOSURE" = "ACCOUNT_CLOSURE",
  "ACCOUNT_CLOSURE_REQUEST_UPDATE" = "ACCOUNT_CLOSURE_REQUEST_UPDATE",
  "ACCOUNT_LIMIT_CHANGE" = "ACCOUNT_LIMIT_CHANGE",
}

export enum ProvisioningTokenEventType {
  TOKEN_CREATED = "TOKEN_CREATED",
  TOKEN_STATUS_UPDATED = "TOKEN_STATUS_UPDATED",
}

export enum ProvisioningTokenMessageReason {
  TOKEN_CREATED = "TOKEN_CREATED",
  LUK_REPLENISHMENT = "LUK_REPLENISHMENT",
  DEVICE_PROVISIONING_RESULT = "DEVICE_PROVISIONING_RESULT",
  OTP_VERIFICATION_RESULT = "OTP_VERIFICATION_RESULT",
}

export enum CardWebhookEvent {
  "CARD_AUTHORIZATION" = "CARD_AUTHORIZATION", // 	An authorization was created on the account using the card
  "CARD_FRAUD_CASE_PENDING" = "CARD_FRAUD_CASE_PENDING", // 	A fraud case was recorded, that needs customers immediate respond
  "CARD_FRAUD_CASE_TIMEOUT" = "CARD_FRAUD_CASE_TIMEOUT", // 	The recorded fraud case didn't received response from the customer
  "CARD_AUTHORIZATION_DECLINE_V2" = "CARD_AUTHORIZATION_DECLINE_V2", // A customer's card transaction was declined
  "CARD_AUTHORIZATION_RESOLUTION" = "CARD_AUTHORIZATION_RESOLUTION", // 	The reservation was cancelled, expired or booked. No push notification for the customer is required for this webhook.
  "CARD_LIFECYCLE_EVENT" = "CARD_LIFECYCLE_EVENT", // The status of the card is changed.
  "CARD_TOKEN_LIFECYCLE" = "CARD_TOKEN_LIFECYCLE", // Push provisioning token is created or updated.
  "SCA_CHALLENGE" = "SCA_CHALLENGE", // payment through browser was created
}

export enum OverdraftApplicationWebhookEvent {
  "OVERDRAFT_APPLICATION" = "OVERDRAFT_APPLICATION", // The status is changed.
  "FREELANCER_OVERDRAFT_INTEREST_RATE_CHANGE" = "FREELANCER_OVERDRAFT_INTEREST_RATE_CHANGE", // The interest rate for freelancer overdraft was changed.
}

export enum PostboxItemEvent {
  POSTBOX_ITEM_CREATED = "POSTBOX_ITEM_CREATED",
}

export type WebhookType =
  | OverdraftApplicationWebhookEvent
  | CardWebhookEvent
  | TransactionWebhookEvent
  | PersonWebhookEvent
  | AccountWebhookEvent
  | PostboxItemEvent
  | BusinessWebhookEvent;

export enum CardAuthorizationDeclineV2Type {
  "3DS_FAILED" = "3DS_FAILED", // We could not approve your transaction because the merchant did not provide correct authentication information. Please try again.
  "AUTHENTICATION_REQUIRED" = "AUTHENTICATION_REQUIRED", // Failed online authentication. Please try again.
  "CARD_BLOCKED" = "CARD_BLOCKED", // Something went wrong. Contact us for further details.
  "CARD_EXPIRED" = "CARD_EXPIRED", // This card has expired. Please use your replacement card. If you have not yet received one, then please contact customer support.
  "CARD_INACTIVE" = "CARD_INACTIVE", // Card not active. Please activate your card and try again.
  "CARD_LOST" = "CARD_LOST", // The card was reported as lost. If you have not received a replacement card, please contact customer support.
  "CARD_STOLEN" = "CARD_STOLEN", // The card was reported as stolen. If you have not received a replacement card, please contact customer support.
  "EXPIRY_DATE_INVALID" = "EXPIRY_DATE_INVALID", // Incorrect card details provided. Please try again.
  "FRAUD_SUSPECTED" = "FRAUD_SUSPECTED", // Something went wrong. Contact us for further details.
  "INSUFFICIENT_FUNDS" = "INSUFFICIENT_FUNDS", // Balance is too low. Top up your account and try again.
  "INVALID_CARD_DETAILS" = "INVALID_CARD_DETAILS", // Invalid card details were provided. Please double-check your card details and ensure that your card is not blocked and try again.
  "INVALID_PIN_BLOCKED" = "INVALID_PIN_BLOCKED", // Card is blocked due to incorrect PIN attempts. Please reset the PIN and try again.
  "LIST_CONTROL" = "LIST_CONTROL", // Spending control violated. Please review the set controls and try again.
  "PIN_INCORRECT" = "PIN_INCORRECT", // Incorrect PIN entered. Please try again.
  "SCA_REQUIRED" = "SCA_REQUIRED", // Authentication is required for this transaction.
  "SPENDING_LIMIT" = "SPENDING_LIMIT", // Spending limit exceeded. Please review the set limits and try again.
  "UNKNOWN" = "UNKNOWN", // The payment was declined for an unclear reason. Please try to make a purchase at a different merchant. If payment still fails, then please order a replacement card.
  "UNSUPPORTED_FUNCTION" = "UNSUPPORTED_FUNCTION", // The operation attempted with your card is not supported.
}

export type CardAuthorizationDeclineV2Reason = {
  type: CardAuthorizationDeclineV2Type;
  id: string;
  message: string;
};

export type Amount = {
  value: number;
  unit: string;
  currency: string;
};

export type Reservation = {
  id: string;
  amount: Amount;
  reservation_type: ReservationType;
  reference: string;
  status: ReservationStatus;
  meta_info: string;
  expires_at: string | null;
  expired_at: string | null;
  resolved_at: string | null;
  description: string;
};

export type Booking = {
  id: string;
  creation_date: string;
  valuta_date: string;
  booking_date: string;
  booking_type: string;
  amount: Amount;
  name?: string;
  description: string;
  recipient_bic: string;
  recipient_iban: string;
  recipient_name: string;
  sender_bic: string;
  sender_iban: string;
  sender_name: string;
  end_to_end_id: string;
  creditor_identifier?: string | null;
  mandate_reference?: string | null;
  transaction_id: string;
  return_transaction_id?: string | null;
  sepa_return_code?: string | null;
  sepa_return_reason?: string | null;
  sepa_return_reason_definition?: string | null;
  meta_info: string | null;
};

export type IntraCustomerTransfer = {
  reference: string;
  recipient_iban: string;
  description?: string;
  amount: Amount;
};

export enum BookingType {
  CANCELLATION_BOOKING = "CANCELLATION_BOOKING",
  CANCELLATION_DOUBLE_BOOKING = "CANCELLATION_DOUBLE_BOOKING",
  CREDIT_TRANSFER_CANCELLATION = "CREDIT_TRANSFER_CANCELLATION",
  CURRENCY_TRANSACTION_CANCELLATION = "CURRENCY_TRANSACTION_CANCELLATION",
  DIRECT_DEBIT = "DIRECT_DEBIT",
  FOREIGN_PAYMENT = "FOREIGN_PAYMENT",
  OTHER = "OTHER",
  SEPA_CREDIT_TRANSFER_RETURN = "SEPA_CREDIT_TRANSFER_RETURN",
  SEPA_CREDIT_TRANSFER = "SEPA_CREDIT_TRANSFER",
  SEPA_DIRECT_DEBIT_RETURN = "SEPA_DIRECT_DEBIT_RETURN",
  SEPA_DIRECT_DEBIT = "SEPA_DIRECT_DEBIT",
  TRANSFER = "TRANSFER",
  INTERNATIONAL_CREDIT_TRANSFER = "INTERNATIONAL_CREDIT_TRANSFER",
  CANCELLATION_SEPA_DIRECT_DEBIT_RETURN = "CANCELLATION_SEPA_DIRECT_DEBIT_RETURN",
  REBOOKING = "REBOOKING",
  CANCELLATION_DIRECT_DEBIT = "CANCELLATION_DIRECT_DEBIT",
  CANCELLATION_SEPA_CREDIT_TRANSFER_RETURN = "CANCELLATION_SEPA_CREDIT_TRANSFER_RETURN",
  CARD_TRANSACTION = "CARD_TRANSACTION",
  INTEREST_ACCRUED = "INTEREST_ACCRUED",
  CANCELLATION_INTEREST_ACCRUED = "CANCELLATION_INTEREST_ACCRUED",
  COMMISSION_OVERDRAFT = "COMMISSION_OVERDRAFT",
  TOP_UP_CARD = "TopUpCard",
  SEPA_INSTANT_CREDIT_TRANSFER = "SEPAInstantCreditTransfer",
  INTRA_CUSTOMER_TRANSFER = "INTRA_CUSTOMER_TRANSFER",
}

export enum CardAuthorizationDeclinedStatus {
  DECLINED = "DECLINED",
  ACCEPTED = "ACCEPTED",
}

export enum POSEntryMode {
  "CHIP" = "CHIP",
  "CONTACTLESS" = "CONTACTLESS",
  "MAG_STRIPE" = "MAG_STRIPE",
  "CARD_NOT_PRESENT" = "CARD_NOT_PRESENT",
  "PHONE" = "PHONE",
  "UNKNOWN" = "UNKNOWN",
}

export enum ChangeRequestStatus {
  AUTHORIZATION_REQUIRED = "AUTHORIZATION_REQUIRED",
  CONFIRMATION_REQUIRED = "CONFIRMATION_REQUIRED",
  COMPLETED = "COMPLETED",
  FAILED = "FAILED",
}

export type CardTransaction = {
  card_id: string;
  type: TransactionType;
  status: CardAuthorizationDeclinedStatus;
  attempted_at: Date;
  pos_entry_mode: POSEntryMode;
  merchant: {
    country_code: string;
    category_code: string;
    name: string;
  };
  amount: Amount;
  original_amount: Amount;
};

export enum IdentificationStatus {
  PENDING = "pending",
  PENDING_SUCCESSFUL = "pending_successful",
  PENDING_FAILED = "pending_failed",
  SUCCESSFUL = "successful",
  FAILED = "failed",
  EXPIRED = "expired",
  CREATED = "created",
  ABORTED = "aborted",
  CANCELED = "canceled",
}

/*
 * Customer Screening and Risk Checks
 * @see @link{https://docs.solarisbank.com/guides/get-started/digital-banking/onboard-person/#customer-due-diligence-cdd}
 */

export enum ScreeningProgress {
  NOT_SCREENED = "NOT_SCREENED",
  POTENTIAL_MATCH = "POTENTIAL_MATCH",
  SCREENED_ACCEPTED = "SCREENED_ACCEPTED",
  SCREENED_DECLINED = "SCREENED_DECLINED",
}

export enum RiskClarificationStatus {
  NOT_SCORED = "NOT_SCORED",
  POTENTIAL_RISK = "POTENTIAL_RISK",
  NORMAL_RISK = "NORMAL_RISK",
  INFORMATION_REQUESTED = "INFORMATION_REQUESTED",
  INFORMATION_RECEIVED = "INFORMATION_RECEIVED",
  RISK_ACCEPTED = "RISK_ACCEPTED",
  RISK_REJECTED = "RISK_REJECTED",
  CUSTOMER_UNRESPONSIVE = "CUSTOMER_UNRESPONSIVE",
  SCORING_NOT_REQUIRED = "SCORING_NOT_REQUIRED",
}

export enum CustomerVettingStatus {
  NOT_VETTED = "NOT_VETTED",
  NO_MATCH = "NO_MATCH",
  POTENTIAL_MATCH = "POTENTIAL_MATCH",
  INFORMATION_REQUESTED = "INFORMATION_REQUESTED",
  INFORMATION_RECEIVED = "INFORMATION_RECEIVED",
  RISK_ACCEPTED = "RISK_ACCEPTED",
  RISK_REJECTED = "RISK_REJECTED",
  CUSTOMER_UNRESPONSIVE = "CUSTOMER_UNRESPONSIVE",
  VETTING_NOT_REQUIRED = "VETTING_NOT_REQUIRED",
}

/*
 * End of Customer Screening and Risk Checks
 */

export enum OverdraftApplicationStatus {
  CREATED = "created",
  INITIAL_SCORING_PENDING = "initial_scoring_pending",
  ACCOUNT_SNAPSHOT_PENDING = "account_snapshot_pending",
  ACCOUNT_SNAPSHOT_VERIFICATION_PENDING = "account_snapshot_verification_pending",
  OFFERED = "offered",
  REJECTED = "rejected",
  OVERDRAFT_CREATED = "overdraft_created",
  EXPIRED = "expired",
}

export enum OverdraftApplicationDecision {
  OFFERED = "OFFERED",
  REJECTED = "REJECTED",
}

export enum DeliveryMethod {
  MOBILE_NUMBER = "mobile_number",
  DEVICE_SIGNING = "device_signing",
}

export type AuthorizeChangeRequestResponse = {
  id: string;
  status: ChangeRequestStatus;
  updated_at: string;
  string_to_sign?: string;
};

export type OverdraftApplication = {
  id: string;
  account_snapshot_id: string | null;
  created_at: string;
  limit: Amount | null;
  credit_record_id: string;
  rejection_reasons: [string] | null;
  decision: OverdraftApplicationDecision | null;
  overdraft_id: string | null;
  person_id: string;
  status: OverdraftApplicationStatus;
  interest_accrual_rate: number;
  overdraft_rate: number;
  interest_conditions_enabled: boolean;
};

export enum OverdraftStatus {
  CREATED = "created",
  LIMIT_SET = "limit_set",
  TERMINATED = "terminated",
}

export type Overdraft = {
  status: OverdraftStatus;
  person_id: string;
  limit: Amount;
  interest_accrual_rate: number;
  overdraft_rate: number;
  interest_conditions_enabled: boolean;
  id: string;
  created_at: string;
  account_id: string;
};

export enum DeviceConsentEventType {
  APPROVED = "APPROVED",
  REJECTED = "REJECTED",
}

export interface DeviceConsentPayload {
  event_type: DeviceConsentEventType;
  confirmed_at: string;
}

export interface DeviceConsent {
  id: string;
  person_id: string;
  event_type: DeviceConsentEventType;
  confirmed_at: string;
  created_at: string;
}

export enum DeviceActivityType {
  APP_START = "APP_START",
  PASSWORD_RESET = "PASSWORD_RESET",
  CONSENT_PROVIDED = "CONSENT_PROVIDED",
}

export interface DeviceActivityPayload {
  device_data: string;
  activity_type: DeviceActivityType;
}

export enum PostboxDocumentType {
  ACCOUNT_STATEMENT = "ACCOUNT_STATEMENT",
  BALANCE_CONFIRMATION = "BALANCE_CONFIRMATION",
  CUSTOMER_INFORMATION = "CUSTOMER_INFORMATION",
  DUNNING_INFORMATION = "DUNNING_INFORMATION",
  LOAN_SCHEDULE = "LOAN_SCHEDULE",
  SECURITIES_INVOICE = "SECURITIES_INVOICE",
  SECURITIES_EVENT = "SECURITIES_EVENT",
  SECURITIES_EVENT_NOTIFICATION = "SECURITIES_EVENT_NOTIFICATION",
  DEPOT_STATEMENT_MIFID = "DEPOT_STATEMENT_MIFID",
  EX_POST_COST_INFORMATION = "EX_POST_COST_INFORMATION",
  DEPOT_STATEMENT = "DEPOT_STATEMENT",
  ASSETS_ACQUISITION = "ASSETS_ACQUISITION",
  ASSETS_ACQUISITION_COSTS = "ASSETS_ACQUISITION_COSTS",
  PROFIT_TAX_STATEMENT = "PROFIT_TAX_STATEMENT",
  YEARLY_TAX_STATEMENT = "YEARLY_TAX_STATEMENT",
  TAX_SETTLEMENT_CALCULATION = "TAX_SETTLEMENT_CALCULATION",
  CREDIT_CARD_STATEMENT = "CREDIT_CARD_STATEMENT",
  RELATIONSHIP_TERMINATION = "RELATIONSHIP_TERMINATION",
  CREDIT_CARD_SECCI = "CREDIT_CARD_SECCI",
  CREDIT_CARD_CONTRACT = "CREDIT_CARD_CONTRACT",
  CREDIT_CARD_CONTRACT_SIGNED = "CREDIT_CARD_CONTRACT_SIGNED",
}

export enum PostboxOwnerType {
  PERSON = "Person",
  BUSINESS = "Business",
}

export enum TopUpStatus {
  ACCEPTED = "ACCEPTED",
  CONFIRMED = "CONFIRMED",
  EXECUTED = "EXECUTED",
  DECLINED = "DECLINED",
  CANCELLED = "CANCELLED",
}

export enum AccountOpeningRequestStatus {
  INITIATED = "INITIATED",
  IN_PROGRESS = "IN_PROGRESS",
  COMPLETED = "COMPLETED",
  REJECTED = "REJECTED",
}

export interface AccountOpeningRequest {
  id: string;
  customer_id: string;
  account_id: string | null;
  customer_type: string;
  product_name: string;
  account_type: string;
  account_purpose: string;
  account_bic: string;
  account_currency: string;
  status: AccountOpeningRequestStatus;
  rejection_reason: {
    failed_validation: string | null;
    details: string | null;
  };
  iban: string | null;
  created_at: string;
  updated_at: string;
}

export enum AccountClosureReason {
  CUSTOMER_WISH = "CUSTOMER_WISH",
  ACCOUNT_REVOCATION = "ACCOUNT_REVOCATION",
  PARTNER_SERVICE_ACCOUNT_TERMINATED = "PARTNER_SERVICE_ACCOUNT_TERMINATED",
  RELATIONSHIP_TERMINATION = "RELATIONSHIP_TERMINATION",
  COMPLIANCE_IMMEDIATE_PARTNER = "COMPLIANCE_IMMEDIATE_PARTNER",
}

export enum AccountClosureStatus {
  INITIATED = "INITIATED",
  CONFIRMED = "CONFIRMED",
  IN_PROGRESS = "IN_PROGRESS",
  COMPLETED = "COMPLETED",
  FAILED = "FAILED",
  REVOKED = "REVOKED",
}

export enum ProductType {
  CURRENT_ACCOUNT_FREELANCER_GERMANY = "CURRENT_ACCOUNT_FREELANCER_GERMANY",
  CURRENT_ACCOUNT_BUSINESS_GERMANY = "CURRENT_ACCOUNT_BUSINESS_GERMANY",
  SUBACCOUNT_FREELANCER_GERMANY = "SUBACCOUNT_FREELANCER_GERMANY",
  SUBACCOUNT_BUSINESS_GERMANY = "SUBACCOUNT_BUSINESS_GERMANY",
}

export enum AccountType {
  CHECKING_SOLE_PROPRIETOR = "CHECKING_SOLE_PROPRIETOR",
  CHECKING_PERSONAL = "CHECKING_PERSONAL",
  CHECKING_BUSINESS = "CHECKING_BUSINESS",
  CHECKING_SUBACCOUNT = "CHECKING_SUBACCOUNT",
}

export interface Question {
  id: string;
  question: string;
  answer_type: "TEXT_ONLY" | "TEXT_AND_FILES";
  deadline: string;
  allowed_document_types: string[];
}

export interface Answer {
  response: string;
  partner_notes: string | null;
  attachments: string[];
  ready_for_review: boolean;
}

export type QuestionAnswerResponse = Question & { answer: Answer };

export interface QuestionSet {
  id: string;
  entity_id: string;
  context_id: string;
  description: string;
  deadline: string;
  recipient: {
    recipient_id: string;
    recipient_type: string;
  };
  questions: Question[];
}

export interface BeneficialOwner {
  id: string;
  beneficial_owner_id: string;
  person_id: string;
  voting_share: number;
  business_id: string;
  fictitious: boolean;
  relationship_to_business: string;
  valid_until: string;
}

export enum CustomerType {
  PERSON = "Person",
  BUSINESS = "Business",
}

export type ActivationDeliveryEventType =
  | "DISPATCHED"
  | "IN_TRANSIT"
  | "DELIVERED"
  | "UNDELIVERED"
  | "LOST"
  | "RETURNED"
  | "SENT"
  | "BOUNCED";

export interface ActivationDeliveryEvent {
  id: string;
  type: ActivationDeliveryEventType;
  provider?: string;
  timestamp: string;
  additional_details?: string;
}

export interface ActivationChallenge {
  id: string;
  type: "activation";
  person_id: string;
  origin: string;
  purpose: "DEVICE_BINDING";
  delivery_method: "SNAILMAIL";
  code: string;
  created_at: string;
  expires_at: string;
  usage_count: number;
  max_usage_count: number;
  invalidated_at: string | null;
  delivery_events: ActivationDeliveryEvent[];
}

# Solaris Mock Server

A super minimal implementation of the Solaris backend.

## Usage

### Running with hot reloading enabled

You need two terminal sessions:

1. `npm run build:hot` (1st terminal session)
2. Optionally (if you haven't built before): `npm run build:docker` (2nd terminal session)
3. `npm run start:docker` (2nd terminal session)
4. Enjoy. You may now access the backoffice at [http://localhost:2091/\_\_BACKOFFICE\_\_/](http://localhost:2091/__BACKOFFICE__/).

### Running tests

1. `npm run start:mockredis` Starts mock redis instance
2. `npm run test` Runs tests

### Example request

```
curl TODO
```

## Backoffice screenshots

![mockSolarisPerson](https://user-images.githubusercontent.com/47757191/189340823-2b200e6f-5068-4a32-8936-9b7b4d7ae38e.png)

### Persons and accounts

Navigate to the URL mentioned above. From there you can send simple, random transaction(s) to your test account.

To add further persons, please have a look at the `savePerson` method.

### Scope

This mock service currently supports (at different extents)

- Accounts
- Statements
- Transfers (incl. Batch Transfers, Timed Orders and Standing Orders)
- Change Requests
- Cards
- Device Binding
- Overdraft
- Seizures
- Direct Debit Returns
- Webhooks
- Customer Due Diligence
- ...

### TAN

For device binding, you can use any combination as the 6-digit TAN (it is not actually verified).

For other TAN confirmation (Change Requests, Transfer confirmation, etc.), you can find the 6-digit code on your user's UI:
![TAN](https://github.com/kontist/mock-solaris/blob/assets/tan.png)

### Onboarding a person - Customer due diligence (CDD)

A successfully onboarded person must have "green" values for screening values.
You can set screening values from the "Person data" section ([More info](https://docs.solarisbank.com/guides/get-started/digital-banking/onboard-person/#customer-due-diligence-cdd))

<img width="532" alt="Screen Shot 2022-07-18 at 11 38 55 AM" src="https://user-images.githubusercontent.com/6367201/179475427-58af2c02-b229-4cab-96a2-089f45356e60.png">

### Seizure Protection

When querying the balance for P-konto accounts, you will get a `seizure_protection` object as stated in this [API](https://docs.solarisgroup.com/api-reference/digital-banking/account-management/#tag/Accounts/paths/~1v1~1accounts~1{account_id}~1balance/get). Since solaris does not support changing an account to P-konto; we mocked the existence of seizure protection.

You can modify the values of seizure protection in this section:

![seizure-protection](https://user-images.githubusercontent.com/47757191/189342102-a69a6a30-bc25-4fc1-bf9a-ba6ee45a76ff.png)

You can also delete the object afterwards:

![allow-delete-seizure-protection](https://user-images.githubusercontent.com/47757191/189342305-284ebf13-af56-4166-b71a-8591eea0f82a.png)

## Device binding with an activation code (QR)

Solaris can bind a device with an activation code sent by letter instead of an SMS OTP. The app scans the QR code on the letter and signs the code with the device key. The mock serves these routes:

| Route                                                    | What it does                                                                                                                                                                                                                                                                          |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /v1/mfa/challenges/activation`                     | Orders a letter (`person_id`, `origin`, `purpose: DEVICE_BINDING`, `delivery_method: SNAILMAIL`). `?invalidate_existing_code=true` replaces the current code. 409 `activation_code_already_exists` without the flag, 409 `activation_code_in_transit` while the letter is on its way. |
| `GET /v1/mfa/challenges/activation?filter[person_id]=…`  | Lists the person's codes. Expired ones only with `filter[include_expired]=true`.                                                                                                                                                                                                      |
| `GET /v1/mfa/challenges/activation/:id`                  | Shows one code.                                                                                                                                                                                                                                                                       |
| `DELETE /v1/mfa/challenges/activation/:id`               | Marks the code expired.                                                                                                                                                                                                                                                               |
| `POST /v1/mfa/challenges/activation/:id/delivery_events` | Adds a delivery event (`DISPATCHED`, `IN_TRANSIT`, `DELIVERED`, `UNDELIVERED`, `LOST`, `RETURNED`, `SENT`, `BOUNCED`).                                                                                                                                                                |
| `GET /v1/mfa/challenges/activation/:id/delivery_events`  | Lists the delivery events, newest first.                                                                                                                                                                                                                                              |

No `/v1` response contains the code itself.

`POST /v1/mfa/devices` takes `challenge_type`: `sms` (default) or `activation_code`. For an `activation_code` device, `PUT /v1/mfa/challenges/signatures/:id` checks the signature: ECDSA P-256 over the code (SHA-256, DER, hex), with the device key. SMS devices keep accepting any signature.

The mock checks the person's current code, then their replaced codes, then these sandbox static codes, which work for any person:

| Code                                                               | Result                                    |
| ------------------------------------------------------------------ | ----------------------------------------- |
| `static_activation_code_valid_abcdefghijklmnopqrstuvwxyz123456789` | 204, device bound                         |
| `static_activation_code_expired_abcdefghijklmnopqrstuvwxyz1234567` | 400 `activation_code_expired`             |
| `static_activation_code_usage_limit_exceeded_abcdefghijklmnopqrst` | 400 `activation_code_usage_limit_reached` |

A code is valid for 3 months (end of day, UTC) and binds at most 5 devices.

### Testing on staging

1. Open the person in the backoffice (`/__BACKOFFICE__/person/:id`), panel "Device binding letters (activation codes)".
2. Press "Order letter", or order the letter from the app.
3. Scan the QR code of the live letter with the app.
4. Press "Mark dispatched" to test the "letter in transit" case and "Mark delivered" to allow a new order. To test an expired code, scan the QR code first and press "Expire" before the app sends the signature, or scan the static expired code: once a letter is expired, the panel no longer shows its QR code.

The static codes and their QR codes are on the same panel. `GET /__BACKOFFICE__/person/:id/activationChallenges` returns the person's codes as JSON, codes included.

### What the mock assumes about Solaris

Each row is a guess about real Solaris. Do not read staging behaviour as proof.

| Mock behaviour                                                           | Basis                                               | Real Solaris                                                                   |
| ------------------------------------------------------------------------ | --------------------------------------------------- | ------------------------------------------------------------------------------ |
| 409 on order while in transit, even with `invalidate_existing_code=true` | Product rule: no new letter while one is in transit | Open. Status and body unknown.                                                 |
| Wrong code: 400 `invalid_signature`                                      | Assumed: one error for a signed code mismatch       | Unknown. The backend maps any 400 or 422.                                      |
| Old (replaced) code: 400 `activation_code_expired`                       | Docs: invalidation "marks as expired"               | Unknown.                                                                       |
| The count rises on a successful verify                                   | Product decision                                    | It may rise at device creation instead. Not proven.                            |
| No `code` in API responses                                               | Solaris engineering                                 | The sandbox and the docs still return it.                                      |
| No code check at device creation                                         | Device creation has no code field                   | Solaris may still check the person's code at creation (the backend maps both). |
| Expiry 3 months, end of day UTC; 5 uses                                  | Sandbox                                             | The docs say 90 days by default; a sample letter says 30 days.                 |

## Configuration

### Enable Redis

### Reference

The following environment variables are supported:

```
SOLARIS_CLIENT_ID=...
SOLARIS_CLIENT_SECRET=...
SOLARIS_CARD_AUTHORIZATION_WEBHOOK_ORIGIN_VERIFICATION_SECRET=...
SOLARIS_OVERDRAFT_APPLICATION_WEBHOOK_ORIGIN_VERIFICATION_SECRET=...
SOLARIS_BIC=SOBKDEBBXXX

MOCKSOLARIS_REDIS_PREFIX=mocksolaris
MOCKSOLARIS_REDIS_SERVER=redis://:pwd@mocks-redis/

SOLARIS_KONTIST_ACCOUNT_ID=mockaccount_id
SOLARIS_KONTIST_ACCOUNT_CLIENT_ID=...
SOLARIS_KONTIST_ACCOUNT_CLIENT_SECRET=...
SOLARIS_KONTIST_BILLING_ACCOUNT_ID=mockaccount_billing_id

KONTIST_IBAN=DE01110101000000000000
KONTIST_DD_BILLING_IBAN=DE02110101000000000000

JOBS_USERNAME=jobuser
JOBS_PASSWORD=jobpassword
```

## Publishing New Version

Create a branch that doesn't have the same name as the tag e.g. NOT v1.0.120

```
git checkout <some_name>
```

Increase the version

```
npm version patch
```

Push the changes with tags

```
git push --follow-tags
```

# XeroConnect APIs Required by Motor Tester

All endpoints require the XeroConnect JWT bearer token unless noted otherwise:

```text
Authorization: Bearer <access_token>
```

The authentication endpoint already exists:

- `POST /api/auth/login`
- Body: `{"email":"<email>","password":"<password>"}`
- Returns: `{"user":<user>,"access_token":"<jwt>"}`

## List known motors

```text
GET /api/motors
```

Returns an array, or an object containing `items`, of motor records:

```json
[
  {
    "id": "motor-id",
    "name": "1425-M001",
    "number": 1,
    "active": true
  }
]
```

Motor selection in the Electron application must use `name`, falling back to
`number` converted to a string. The endpoint should return only motors that are
eligible to be tested.

## Reserve a new motor number

```text
POST /api/motors/next
```

The request body should be empty. The server must atomically allocate and
reserve the next motor number so concurrent users cannot receive duplicates.

```json
{
  "motor": {
    "id": "motor-id",
    "name": "1425-M042",
    "number": 42,
    "active": true
  }
}
```

## Submit motor test results

```text
POST /api/motors/test-results
```

Body:

```json
{
  "motorName": "1425-M042",
  "testedAt": "2026-12-30T15:30:00.000Z",
  "csvRows": [
    "voltage,velocity,current",
    "6.0,100.0,12.4"
  ]
}
```

- `motorName` is the selected or newly allocated motor identifier.
- `testedAt` is an ISO 8601 UTC timestamp captured by the Electron application
  when the test is started.
- `csvRows` contains the header and data lines returned by the roboRIO. It is
  the exact data published as the `/MotorTester/CsvRows` string array.
- The server should validate that `motorName` belongs to the authenticated
  organization/user and that the CSV is non-empty.
- Store the motor test by motor, timestamp, submitting user, and raw CSV data.
- Return `201` with a test identifier and the stored timestamp:

```json
{
  "id": "test-id",
  "motorName": "1425-M042",
  "testedAt": "2026-12-30T15:30:00.000Z"
}
```

## Security and error handling

- Reject unauthenticated and unauthorized requests with `401` or `403`.
- Use `404` when a requested motor does not exist.
- Use `409` if a motor number is already reserved or a test submission conflicts.
- Return JSON errors in a consistent form:

```json
{
  "statusCode": 400,
  "message": "Human-readable description"
}
```

The Motor Tester application should never accept an API key, password, or
motor test data in a URL query string.

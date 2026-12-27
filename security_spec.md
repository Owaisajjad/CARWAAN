# CARwaan Security Specification

## 1. Data Invariants
1. **No self-assigned Admin**: Users creating `/users/{uid}` may only set `role` to `'passenger'` or `'driver'`. Admin access requires a trusted `/admins/{uid}` record or the verified bootstrapped admin email (`owaisnokhar@gmail.com` with `email_verified == true`).
2. **Driver approval authority**: Drivers creating `/drivers/{driverId}` must have `profileId == request.auth.uid`, `approvalStatus == 'pending'`, and `isActive == false`. Only admins can approve, reject, or toggle `isActive`.
3. **Fare & route authority**: Only admins can create, update, or delete `/routes/{routeId}` and `/fareRules/{ruleId}`.
4. **Booking approval sequence**:
   - Passenger create MUST start at `bookingStatus == 'PENDING_ADMIN_APPROVAL'`, `driverId == ''`, `finalFare == 0`, and `fareAcceptanceStatus == 'pending'`, referencing an existing `/routes/{routeId}` document.
   - Only admins can transition to `APPROVED`, `WAITING_FOR_DRIVER`, `REJECTED`, `COLLECTING_DETAILS`, `ERROR_REQUIRES_ADMIN`, assign `driverId`, or set/modify `finalFare`.
   - Only the assigned driver can accept (`WAITING_FOR_DRIVER` → `WAITING_FOR_CUSTOMER_FARE_ACCEPTANCE`), decline (`WAITING_FOR_DRIVER` → `APPROVED` clearing assignment), start (`CONFIRMED` → `IN_PROGRESS`), or complete (`IN_PROGRESS` → `COMPLETED`).
   - Only the owning passenger can accept/reject the final fare (`WAITING_FOR_CUSTOMER_FARE_ACCEPTANCE` with `finalFare > 0` and non-empty `driverId`) or cancel permitted active requests.
5. **Terminal state lock**: Non-admins cannot mutate bookings in `COMPLETED`, `REJECTED`, or `CANCELLED`.
6. **PII isolation**: Contact records live in `/users/{uid}/private/contact` readable only by owner or admin; `/drivers/{driverId}` is readable only by owner driver or admin.
7. **Chat & live GPS isolation**: Messages and GPS locations are gated by the parent `/bookings/{bookingId}` document. Chat writes stop after `COMPLETED`/`CANCELLED`. Driver GPS writes are permitted only by the assigned driver during `CONFIRMED` or `IN_PROGRESS`.

## 2. Dirty Dozen Payloads (All Must Fail with `PERMISSION_DENIED`)
1. Passenger creates `/users/{uid}` with `role: "admin"`.
2. Driver creates `/drivers/{uid}` with `approvalStatus: "approved"` and `isActive: true`.
3. Driver updates own `/drivers/{uid}` to flip `approvalStatus: "approved"`.
4. Passenger creates `/fareRules/hack` setting `baseFare: 1`.
5. Passenger creates `/bookings/b1` with `bookingStatus: "CONFIRMED"` and `finalFare: 10`.
6. Passenger updates own booking to jump from `PENDING_ADMIN_APPROVAL` directly to `CONFIRMED`.
7. Passenger sends shadow field `isPaid: true` when updating a booking.
8. Unverified email account (`email_verified: false`) tries to spoof admin email.
9. Random passenger tries to read `/users/{otherUid}/private/contact`.
10. Random user tries to read `/bookings/{bookingId}/messages/{messageId}` for a booking they are not part of.
11. Assigned driver tries to update `finalFare` on their assigned booking.
12. Assigned driver tries to write `/driverLocations/{bookingId}` after `bookingStatus` is `COMPLETED`.

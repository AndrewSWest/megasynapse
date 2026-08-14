# Stripe Webhook Testing Guide

This guide explains how to test Stripe webhooks locally using the Stripe CLI and the integration tests.

## Prerequisites

1. **Stripe CLI installed** - [Installation guide](https://stripe.com/docs/stripe-cli#install)
2. **Stripe account** - Test mode enabled
3. **Environment variables configured**:
   - `STRIPE_SECRET_KEY`
   - `STRIPE_WEBHOOK_SECRET`
   - `STRIPE_PUBLISHABLE_KEY`

## Running Integration Tests

### All Stripe Tests

```bash
# Run all Stripe tests (webhooks + payments)
npm test -- --testPathPattern="stripe" --verbose

# Run with extended timeout for API calls
npm test -- --testPathPattern="stripe" --testTimeout=60000 --verbose
```

### Webhook Tests Only

```bash
npm test -- --testPathPattern="stripeWebhooks.integration.test" --verbose
```

### Payment Flow Tests Only

```bash
npm test -- --testPathPattern="stripePayments.integration.test" --verbose
```

## Test Coverage Summary

| Test Suite | Passed | Skipped | Description |
|------------|--------|---------|-------------|
| `stripeWebhooks.integration.test.ts` | 16 | 0 | Webhook handler coverage |
| `stripePayments.integration.test.ts` | 26 | 11 | Payment flow coverage (skipped tests require full API key) |
| `stripeHelpers.test.ts` | 17 | 0 | Helper function coverage |
| **Total** | **59** | **11** | 70 total tests |

### Webhook Test Coverage

| Event | Test Cases |
|-------|------------|
| `checkout.session.completed` | New subscription, returning user, discount codes, missing metadata |
| `customer.subscription.updated` | Status changes, trial ending, subscription not found |
| `customer.subscription.deleted` | Cancellation, non-existent subscription |
| `invoice.payment_failed` | Payment failure, invoice without subscription |
| Signature validation | Missing signature, invalid signature, expired timestamp |
| Error handling | Database errors, unhandled event types |

### Payment Flow Test Coverage

| Category | Test Cases |
|----------|------------|
| Configuration | Stripe setup, publishable key, webhook secret, API key type |
| Checkout Sessions | Launch/Build plans, monthly/annual billing, trial periods, pricing, promotion codes |
| Customer Management | Create, retrieve, update, list customers |
| Payment Methods | Visa, Mastercard, Amex, Discover (requires full API key) |
| Subscriptions | Success, declined, insufficient funds, expired, processing error, fraud (requires full API key) |
| Subscription Lifecycle | Retrieve, cancel at period end, cancel immediately (requires full API key) |
| Plan Pricing | Monthly/annual prices, discounts, trial days, slot limits |

## Stripe Test PaymentMethod Tokens (Recommended)

For integration tests, use `pm_card_*` tokens instead of raw card numbers for PCI compliance:

| Token | Description |
|-------|-------------|
| `pm_card_visa` | Successful Visa payment |
| `pm_card_mastercard` | Successful Mastercard payment |
| `pm_card_amex` | Successful Amex payment |
| `pm_card_discover` | Successful Discover payment |
| `pm_card_chargeDeclined` | Generic decline |
| `pm_card_chargeDeclinedInsufficientFunds` | Insufficient funds |
| `pm_card_chargeDeclinedExpiredCard` | Expired card |
| `pm_card_chargeDeclinedFraudulent` | Fraudulent card |
| `pm_card_chargeDeclinedProcessingError` | Processing error |

**Reference**: https://docs.stripe.com/testing

## Test Card Numbers (for manual/UI testing)

Use these test cards in Stripe Checkout or payment forms:

| Card Number | Description |
|-------------|-------------|
| `4242424242424242` | Successful payment |
| `4000000000000002` | Generic decline |
| `4000000000009995` | Insufficient funds |
| `4000000000000069` | Expired card |
| `4000000000003220` | 3D Secure required (succeeds) |
| `5555555555554444` | Mastercard |
| `378282246310005` | American Express |

**Note**: Use any future expiry date (e.g., 12/25) and any 3-digit CVC.

## API Key Permissions

Some tests require a full Stripe secret key (`sk_test_...`). Tests that require payment method creation will be skipped when using a restricted key (`rk_test_...`).

### Tests requiring full API key:
- Payment method creation
- Direct subscription creation with test cards
- Subscription lifecycle management
- Coupon application

### Tests that work with restricted keys:
- Checkout session creation
- Customer management
- Webhook signature validation
- Plan configuration verification

## Testing with Stripe CLI

### 1. Login to Stripe CLI

```bash
stripe login
```

### 2. Start Webhook Forwarding

In a terminal, start the webhook listener:

```bash
stripe listen --forward-to http://localhost:5000/api/webhooks/stripe
```

This will output a webhook signing secret like:
```
> Ready! Your webhook signing secret is whsec_xxx...
```

**Important**: Copy this secret and use it as `STRIPE_WEBHOOK_SECRET` for local testing.

### 3. Trigger Test Events

In another terminal, trigger events:

```bash
# Test checkout completion
stripe trigger checkout.session.completed

# Test subscription update
stripe trigger customer.subscription.updated

# Test subscription cancellation
stripe trigger customer.subscription.deleted

# Test payment failure
stripe trigger invoice.payment_failed
```

### 4. Using the Test Script

We provide a helper script for easier testing:

```bash
# Make the script executable
chmod +x scripts/test-stripe-webhooks.sh

# Run the script
./scripts/test-stripe-webhooks.sh
```

## Webhook Events Reference

### checkout.session.completed

Triggered when a customer completes checkout. Our handler:
- Creates or updates the local subscription record
- Stores customer ID and subscription ID
- Sets plan tier and billing period from metadata
- Extracts any discount codes

**Expected metadata**:
```json
{
  "userId": "user-123",
  "planTier": "basic|premium|elite",
  "billingPeriod": "monthly|annual"
}
```

### customer.subscription.updated

Triggered when subscription status changes (renewal, plan change, trial end). Our handler:
- Updates local subscription status
- Updates the current period end date
- Updates discount code if applicable

### customer.subscription.deleted

Triggered when a subscription is canceled (immediately or at period end). Our handler:
- Marks local subscription as "canceled"
- Updates the final period end date

### invoice.payment_failed

Triggered when a payment attempt fails. Our handler:
- Marks subscription as "past_due"
- Enables the renewal flow for the user

## Debugging Tips

### Check Webhook Logs

View incoming webhook events in Stripe Dashboard:
1. Go to [Stripe Dashboard](https://dashboard.stripe.com/test/webhooks)
2. Click on your webhook endpoint
3. View recent events and their responses

### Check Application Logs

Look for `[Stripe Webhook]` prefixed log entries:

```bash
# In the application logs, look for:
[Stripe Webhook] Received event: checkout.session.completed
[Stripe Webhook] Subscription created/updated for user xxx
```

### Common Issues

| Issue | Solution |
|-------|----------|
| 400 "Missing stripe-signature header" | Ensure `stripe-signature` header is present |
| 400 "Invalid signature" | Check `STRIPE_WEBHOOK_SECRET` matches CLI secret |
| 500 "Webhook handler failed" | Check database connection and logs |
| Missing subscription locally | Ensure checkout metadata includes userId |

## Thin Events vs Full Events

Stripe offers two event formats:

1. **Full Events** (Standard): Contains complete object data
2. **Thin Events**: Contains only object ID, requires separate API call

Our implementation uses **Full Events** for the subscription lifecycle events:
- `checkout.session.completed`
- `customer.subscription.updated`
- `customer.subscription.deleted`
- `invoice.payment_failed`

These events use the standard format and include full object data, so no separate webhook URL is needed.

## Production Webhook Setup

For production, configure your webhook in Stripe Dashboard:

1. Go to **Developers → Webhooks**
2. Click **Add endpoint**
3. Enter your production URL: `https://your-domain.com/api/webhooks/stripe`
4. Select these events:
   - `checkout.session.completed`
   - `customer.subscription.updated`
   - `customer.subscription.deleted`
   - `invoice.payment_failed`
5. Copy the signing secret and set `STRIPE_WEBHOOK_SECRET`

#!/bin/bash

# Stripe CLI Webhook Testing Script
# This script helps test Stripe webhooks locally using the Stripe CLI

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

echo -e "${BLUE}==========================================${NC}"
echo -e "${BLUE}  Stripe Webhook Testing Script${NC}"
echo -e "${BLUE}==========================================${NC}"
echo ""

# Check if Stripe CLI is installed
if ! command -v stripe &> /dev/null; then
    echo -e "${RED}Error: Stripe CLI is not installed${NC}"
    echo ""
    echo "Install it with:"
    echo "  - macOS: brew install stripe/stripe-cli/stripe"
    echo "  - Linux: See https://stripe.com/docs/stripe-cli#install"
    echo "  - Windows: scoop install stripe"
    exit 1
fi

# Check if logged in
if ! stripe config --list &> /dev/null; then
    echo -e "${YELLOW}You need to login to Stripe CLI first${NC}"
    echo "Run: stripe login"
    exit 1
fi

echo -e "${GREEN}Stripe CLI is installed and configured${NC}"
echo ""

# Get the webhook URL
WEBHOOK_URL="${WEBHOOK_URL:-http://localhost:5000/api/webhooks/stripe}"
echo -e "Webhook URL: ${BLUE}${WEBHOOK_URL}${NC}"
echo ""

# Function to trigger an event
trigger_event() {
    local event_type=$1
    local description=$2
    
    echo -e "${YELLOW}Triggering: ${event_type}${NC}"
    echo -e "Description: ${description}"
    echo ""
    
    stripe trigger "$event_type" 2>&1
    
    echo ""
    echo -e "${GREEN}Event triggered successfully${NC}"
    echo "---"
    echo ""
}

# Menu
echo -e "${BLUE}Available webhook events to test:${NC}"
echo ""
echo "1) checkout.session.completed - Customer completes checkout"
echo "2) customer.subscription.updated - Subscription status changes"
echo "3) customer.subscription.deleted - Subscription is canceled"
echo "4) invoice.payment_failed - Payment attempt fails"
echo "5) Run all events in sequence"
echo "6) Start webhook forwarding (listen mode)"
echo "7) Exit"
echo ""

read -p "Select an option (1-7): " choice

case $choice in
    1)
        trigger_event "checkout.session.completed" "Simulates a customer completing checkout"
        ;;
    2)
        trigger_event "customer.subscription.updated" "Simulates a subscription status update"
        ;;
    3)
        trigger_event "customer.subscription.deleted" "Simulates a subscription cancellation"
        ;;
    4)
        trigger_event "invoice.payment_failed" "Simulates a failed payment"
        ;;
    5)
        echo -e "${BLUE}Running all webhook events...${NC}"
        echo ""
        trigger_event "checkout.session.completed" "Checkout completion"
        sleep 2
        trigger_event "customer.subscription.updated" "Subscription update"
        sleep 2
        trigger_event "customer.subscription.deleted" "Subscription deletion"
        sleep 2
        trigger_event "invoice.payment_failed" "Payment failure"
        echo -e "${GREEN}All events triggered!${NC}"
        ;;
    6)
        echo -e "${BLUE}Starting webhook forwarding...${NC}"
        echo -e "Events will be forwarded to: ${WEBHOOK_URL}"
        echo ""
        echo -e "${YELLOW}Press Ctrl+C to stop${NC}"
        echo ""
        stripe listen --forward-to "$WEBHOOK_URL" --events checkout.session.completed,customer.subscription.updated,customer.subscription.deleted,invoice.payment_failed
        ;;
    7)
        echo "Goodbye!"
        exit 0
        ;;
    *)
        echo -e "${RED}Invalid option${NC}"
        exit 1
        ;;
esac

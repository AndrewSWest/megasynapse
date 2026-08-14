import { useLocation } from "wouter";
import { Button } from "@/components/ui/button";

export const PRICING_URL = "https://www.megasynapse.com/#pricing";

interface ExplorePricingButtonProps {
  label?: string;
  fullWidth?: boolean;
  asLink?: boolean;
}

export function ExplorePricingButton({ 
  label = "Explore Pricing", 
  fullWidth = false,
  asLink = false 
}: ExplorePricingButtonProps) {
  if (asLink) {
    return (
      <Button
        asChild
        className={`bg-emerald hover:bg-emerald/90 text-charcoal font-inter-tight font-semibold ${fullWidth ? "w-full" : "py-3 px-6"}`}
        data-testid="button-explore-pricing"
      >
        <a href={PRICING_URL}>{label}</a>
      </Button>
    );
  }

  return (
    <Button
      variant="outline"
      onClick={() => window.location.href = PRICING_URL}
      className={`border-emerald text-emerald hover:bg-emerald hover:text-charcoal font-inter-tight font-semibold ${fullWidth ? "w-full" : "py-3 px-6"}`}
      data-testid="button-explore-pricing"
    >
      {label}
    </Button>
  );
}

interface SubscriptionButtonsProps {
  fromPath: string;
}

export function SubscriptionButtons({ fromPath }: SubscriptionButtonsProps) {
  const [, setLocation] = useLocation();

  return (
    <>
      <Button
        onClick={() => setLocation(`/checkout/basic/monthly?from=${fromPath}`)}
        className="bg-amber-500 hover:bg-amber-600 text-white font-inter-tight font-semibold py-3 px-6"
        data-testid="button-free-trial"
      >
        Start Free Trial
      </Button>
      <ExplorePricingButton />
    </>
  );
}

import { useEffect } from "react";
import { useLocation, useSearch } from "wouter";

const CHECKOUT_ORIGIN_KEY = "checkout_origin";

export function saveCheckoutOrigin(origin: string) {
  try {
    sessionStorage.setItem(CHECKOUT_ORIGIN_KEY, origin);
  } catch {
  }
}

export function getCheckoutOrigin(): string | null {
  try {
    return sessionStorage.getItem(CHECKOUT_ORIGIN_KEY);
  } catch {
    return null;
  }
}

export function clearCheckoutOrigin() {
  try {
    sessionStorage.removeItem(CHECKOUT_ORIGIN_KEY);
  } catch {
  }
}

export default function Checkout() {
  const [, setLocation] = useLocation();
  const searchString = useSearch();
  const searchParams = new URLSearchParams(searchString);
  const isCanceled = searchParams.get("canceled") === "true";

  useEffect(() => {
    if (isCanceled) {
      const origin = getCheckoutOrigin();
      clearCheckoutOrigin();
      
      if (origin) {
        setLocation(origin);
      } else {
        setLocation("/");
      }
    } else {
      setLocation("/");
    }
  }, [isCanceled, setLocation]);

  return null;
}

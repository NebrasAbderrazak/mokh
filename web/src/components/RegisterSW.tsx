"use client";
import { BASE } from "@/lib/base";
import { useEffect } from "react";

export function RegisterSW() {
  useEffect(() => {
    if ("serviceWorker" in navigator) navigator.serviceWorker.register(`${BASE}/sw.js`, { scope: BASE }).catch(() => {});
  }, []);
  return null;
}

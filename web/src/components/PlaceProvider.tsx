"use client";
import { createContext, useContext, useState } from "react";
import { claim } from "@/lib/outbox";
import { NOWHERE, type Place } from "@/lib/place";

const Ctx = createContext<Place>(NOWHERE);
/** Gives every screen the signed-in person's currency and clock. */
export function PlaceProvider({ place, who, children }: { place: Place; who: string; children: React.ReactNode }) {
  // Before any screen below looks at the lines waiting on this device.
  useState(() => { if (typeof window !== "undefined") claim(who); });
  return <Ctx.Provider value={place}>{children}</Ctx.Provider>;
}
export const usePlace = () => useContext(Ctx);

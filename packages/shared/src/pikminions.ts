// SPDX-License-Identifier: MPL-2.0
// Copyright (c) 2026 Matthew Williams

import type { PikminGrowth, PikminSpecies } from "@t3tools/contracts";

export const pikminSpecies: ReadonlyArray<PikminSpecies> = [
  "red",
  "yellow",
  "blue",
  "purple",
  "white",
  "rock",
  "winged",
  "ice",
  "glow",
];

export function assignedPikminSpecies(identity: string): PikminSpecies {
  let hash = 1_469_598_103_934_665_603n;
  for (const byte of new TextEncoder().encode(identity)) {
    hash = BigInt.asUintN(64, (hash ^ BigInt(byte)) * 1_099_511_628_211n);
  }
  return pikminSpecies[Number(hash % BigInt(pikminSpecies.length))]!;
}

export function pikminAvatarPath(
  species: PikminSpecies,
  growth: PikminGrowth = "reference",
  animated = false,
): string {
  return `/me-code/pikminions/${species}${growth === "reference" ? "" : `-${growth}`}${animated ? "-animated" : ""}.svg`;
}

import type { LiveDetails } from '../../../../src/shared/types';

/** Within this a player is "at" the place. */
const AT_METRES = 500;
/** Within this a player is "near" it; further out the nearest place says too little. */
const NEAR_METRES = 2500;

/** Where a player is by the nearest named place of the map, with how far away it is; null without one or when it is far. */
export function placeLabel(details: LiveDetails | undefined): { label: string; distance: string } | null {
  if (details?.place === undefined || details.placeDistance === undefined || details.placeDistance > NEAR_METRES) return null;
  const { place, placeDistance } = details;
  return {
    label: placeDistance <= AT_METRES ? place : `near ${place}`,
    distance: placeDistance >= 1000 ? `${(placeDistance / 1000).toFixed(1)} km` : `${placeDistance} m`,
  };
}

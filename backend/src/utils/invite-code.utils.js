import { randomInt } from "node:crypto";

import { TRIP_LIMITS } from
  "../constants/trip.constants.js";

const CHARACTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export const generateInviteCode = () => {
  let code = "";

  for (
    let i = 0;
    i < TRIP_LIMITS.INVITE_CODE_LENGTH;
    i++
  ) {
    const index = randomInt(CHARACTERS.length);

    code += CHARACTERS[index];
  }

  return code;
};
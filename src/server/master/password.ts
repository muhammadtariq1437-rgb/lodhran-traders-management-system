import bcrypt from "bcryptjs";
import { randomBytes } from "node:crypto";

export const hashPasswordPlain = (pw: string) => bcrypt.hash(pw, 12);

/** Strong temporary password: 4 groups of 4 from an unambiguous alphabet (~80 bits). */
export function generatePassword() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
  const bytes = randomBytes(16);
  let out = "";
  for (let i = 0; i < 16; i++) { out += alphabet[bytes[i] % alphabet.length]; if (i % 4 === 3 && i < 15) out += "-"; }
  return out;
}

export function passwordProblems(pw: string) {
  const p: string[] = [];
  if (pw.length < 10) p.push("at least 10 characters");
  if (!/[A-Za-z]/.test(pw) || !/\d/.test(pw)) p.push("letters and numbers");
  return p;
}

/** The 39 confirmed medicine names supplied by the client. Names only — no packaging, prices or stock are invented. */
export const CONFIRMED_MEDICINES = [
  "ZOREX", "ALLIUM PLUS", "RESPIREX", "ALPINE-C", "MINROVIT", "CYTOZYME", "ELECTRAL", "ADICAN", "NUTRISAN", "BOGART",
  "BUTYRICID PLUS", "MAXON", "COPPERSAN", "IMMUNO SHIELD", "ROXIN", "OPTICOP", "REXIDO", "LUSHBON", "NOVICAL", "BONIVIN",
  "PULSEJET", "HYFLEX", "KARLIFORA", "AMBLEX", "BECOVIR", "K-VITAL", "FS-VITAL", "MULTI VITAL", "KIMVITAL", "PULMUNE",
  "WOXIN-10", "LYSINEX", "NOVOKLON", "IMMUNOTIC", "PHYTOGAIN", "BAZIRO", "OXYGENIX", "CORTOL", "PROLIVIT",
] as const;

export const DEFAULT_UNITS = [
  { code: "bottle", name: "Bottle", allowsFraction: false },
  { code: "packet", name: "Packet", allowsFraction: false },
  { code: "box", name: "Box", allowsFraction: false },
  { code: "carton", name: "Carton", allowsFraction: false },
  { code: "can", name: "Can", allowsFraction: false },
  { code: "piece", name: "Piece", allowsFraction: false },
  { code: "g", name: "Gram (g)", allowsFraction: true },
  { code: "kg", name: "Kilogram (kg)", allowsFraction: true },
  { code: "ml", name: "Millilitre (ml)", allowsFraction: true },
  { code: "L", name: "Litre (L)", allowsFraction: true },
];

export const DEFAULT_EXPENSE_CATEGORIES = [
  { name: "Bilty / Freight", isFreight: true }, { name: "Transport" }, { name: "Rent" }, { name: "Salaries" }, { name: "Utilities" },
  { name: "Software" }, { name: "Internet" }, { name: "Supplies" }, { name: "Packaging" }, { name: "Maintenance" }, { name: "Marketing" }, { name: "Miscellaneous" },
];

export const DEFAULT_PAYMENT_METHODS = [
  { code: "cash", name: "Cash" }, { code: "bank_transfer", name: "Bank transfer" }, { code: "cheque", name: "Cheque" },
  { code: "easypaisa", name: "Easypaisa" }, { code: "jazzcash", name: "JazzCash" }, { code: "other", name: "Other" },
];

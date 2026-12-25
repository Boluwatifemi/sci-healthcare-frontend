/**
 * The protocol glossary (#496).
 *
 * One list of terms, with the wording in the message catalogues under
 * `glossary.terms.<id>.term` and `glossary.terms.<id>.definition`, so every
 * tooltip and the glossary on the How-it-works page read the same,
 * translated text. Adding a term here without its messages fails the
 * catalogue test, which checks every id against the English catalogue.
 */
export const GLOSSARY_TERMS = [
  'voucher',
  'escrow',
  'claim',
  'attestation',
  'attester',
  'disputeWindow',
  'settlement',
  'refund',
  'beneficiaryRef',
  'trustline',
] as const;

export type GlossaryTermId = (typeof GLOSSARY_TERMS)[number];

export function isGlossaryTerm(value: string): value is GlossaryTermId {
  return (GLOSSARY_TERMS as readonly string[]).includes(value);
}

export function glossaryTermKey(id: GlossaryTermId): string {
  return `glossary.terms.${id}.term`;
}

export function glossaryDefinitionKey(id: GlossaryTermId): string {
  return `glossary.terms.${id}.definition`;
}

/** Anchor for the term's entry in the glossary on the How-it-works page. */
export function glossaryAnchor(id: GlossaryTermId): string {
  return `glossary-${id}`;
}

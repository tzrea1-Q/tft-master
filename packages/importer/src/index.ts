// Importing guides (S36–S38): what this machine reads from a source, the model
// that puts it on the guide skeleton, and the season's names to check it by.
export { draftId, toDrafts } from "./clean.ts";
export { namesOf, type NameKind, type Names } from "./names.ts";
export { MAX_LINEUPS, outline, parseOutline, type OutlineEntry } from "./outline.ts";
export { decodeCodes, pictureFacts, type PictureFacts, type PictureTools } from "./picture.ts";
export { buildImportMessages, parseLineupsJson, renderFacts, structure, systemPrompt, type Material, type RawLineup, type Structured } from "./structure.ts";
export { SPEECH_YUAN_PER_HOUR, transcribe } from "./speech.ts";

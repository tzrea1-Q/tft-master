// Usage: node packages/gamefiles/src/cli/anonymize.ts <raw recording dir> <fixture dir>
import { anonymizeRecording } from "../anonymize.ts";

const [inDir, outDir] = process.argv.slice(2);
if (!inDir || !outDir) {
  console.error("usage: anonymize <raw recording dir> <fixture dir>");
  process.exit(2);
}
const result = anonymizeRecording(inDir, outDir);
console.log(`wrote ${result.snapshots} snapshots and ${result.logLines} log lines to ${outDir}`);

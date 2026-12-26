// Prints the newest tested commit of main (docs/delivery.md, "After the merge"), for whoever installs
// a version:
//
//   node scripts/tested-commit.mjs
//
// The script itself stands in the factory, whose automation `releases` runs it too.
import "../factory/land/tested-commit.mjs";

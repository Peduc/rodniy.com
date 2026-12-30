import { writeFileSync, copyFileSync } from "node:fs";
copyFileSync("dist/chess/index.html", "dist/index.html");
copyFileSync("CNAME", "dist/CNAME");
writeFileSync("dist/.nojekyll", "");

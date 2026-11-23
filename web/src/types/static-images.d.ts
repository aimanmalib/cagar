// Types for static image imports (`import shot from "./x.webp"`). Next writes the same reference into next-env.d.ts,
// but that file is generated and not committed, so a clean checkout would not know the image modules without this.
/// <reference types="next/image-types/global" />

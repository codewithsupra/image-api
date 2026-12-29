import sharp from "sharp";

// Uploads are untrusted, so only the decoders we support are enabled.
// This keeps SVG, PDF, TIFF and others away from the image library entirely.
sharp.block({ operation: ["VipsForeignLoad"] });
sharp.unblock({
  operation: [
    "VipsForeignLoadJpeg",
    "VipsForeignLoadPng",
    "VipsForeignLoadWebp",
    "VipsForeignLoadHeif", // AVIF
  ],
});

// Every image is different, so caching would only use up memory.
sharp.cache(false);

export { sharp };

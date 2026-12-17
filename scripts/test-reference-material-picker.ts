/**
 * Reference material picker pure helpers (#419).
 *
 * Fast, pure coverage, no React/database/network:
 * - eligibility delegates to the shared Reference-attachment gate and adds only
 *   the deployment file gate and the Single prompt image vision gate; it lists
 *   Materials in authored order and never widens eligibility;
 * - the preview shape renders metadata + truncated extracted text, an image
 *   thumbnail URL when one exists, or an honest empty state;
 * - attached Material ids are read from the stored attachment shapes.
 *
 * Run with: npm run test:reference-material-picker
 */

import {
  REFERENCE_MATERIAL_EXCERPT_LIMIT,
  attachedReferenceMaterialIds,
  eligibleReferenceMaterials,
  formatReferenceMaterialBytes,
  referenceMaterialEmptyMessage,
  referenceMaterialPreview,
  type EligibleReferenceMaterialArgs,
} from "../src/lib/reference-material-picker";
import type {
  MaterialDisclosure,
  MaterialItem,
  QuestionAssetRecord,
  ReferenceTurnAttachment,
} from "../src/lib/types";
import { assert, equal, suite } from "../tests/harness/index";

const FORWARDABLE: MaterialDisclosure = {
  shownToExaminee: true,
  inAgentContext: true,
  downloadable: false,
  forwardable: true,
};

function fileItem(
  id: string,
  title: string,
  assetId: number,
  disclosure: Partial<MaterialDisclosure> = {},
): MaterialItem {
  return {
    id,
    kind: "file",
    title,
    assetId,
    disclosure: { ...FORWARDABLE, ...disclosure },
  };
}

function asset(id: number, overrides: Partial<QuestionAssetRecord> = {}): QuestionAssetRecord {
  return {
    id,
    organizationId: 1,
    questionId: 1,
    storageKey: `asset-${id}`,
    filename: "brief.md",
    mimeType: "text/markdown",
    sizeBytes: 512,
    contentHash: `hash-${id}`,
    scanStatus: "clean",
    extractedText: "# Brief\n\nThe supporting brief body.",
    extraction: null,
    createdByUserId: null,
    createdByName: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

function eligibilityArgs(
  overrides: Partial<EligibleReferenceMaterialArgs> = {},
): EligibleReferenceMaterialArgs {
  return {
    materialItems: [],
    assets: [],
    fileCapabilitiesEnabled: true,
    target: "reference-prompt",
    capabilities: { filesIn: true, imagesIn: true },
    modelSupportsVision: true,
    ...overrides,
  };
}

async function main(): Promise<void> {
  console.log("Eligibility follows the Reference-attachment gate");
  {
    const eligible = fileItem("eligible", "Eligible brief", 1);
    const hidden = fileItem("hidden", "Hidden brief", 2, { shownToExaminee: false });
    const notForwardable = fileItem("download-only", "Download-only brief", 3, { forwardable: false });
    const unclean = fileItem("unclean", "Unclean brief", 4);
    const missingAsset = fileItem("missing", "Missing Asset", 99);
    const textItem: MaterialItem = {
      id: "legacy-text",
      kind: "text",
      title: "Legacy text",
      text: "Inline text",
      disclosure: FORWARDABLE,
    };
    const image = fileItem("image", "Site photo", 5);
    const assets = [
      asset(1),
      asset(2),
      asset(3),
      asset(4, { scanStatus: "infected" }),
      asset(5, { filename: "site.png", mimeType: "image/png", extractedText: null }),
    ];
    const items = [eligible, hidden, notForwardable, unclean, missingAsset, textItem, image];

    const listed = eligibleReferenceMaterials(
      eligibilityArgs({ materialItems: items, assets }),
    );
    equal(
      listed.map(({ item }) => item.id).join(","),
      "eligible,image",
      "only shown, clean, Forwardable file Materials are listed, in authored order",
    );
    equal(
      listed[0]?.asset.id,
      1,
      "each option carries the Material Item and its clean file Asset",
    );

    equal(
      eligibleReferenceMaterials(
        eligibilityArgs({ materialItems: items, assets, fileCapabilitiesEnabled: false }),
      ).length,
      0,
      "the deployment file gate hides every option",
    );

    equal(
      eligibleReferenceMaterials(
        eligibilityArgs({ materialItems: items, assets, modelSupportsVision: false }),
      ).map(({ item }) => item.id).join(","),
      "eligible",
      "a Single prompt image needs a vision-capable Model",
    );

    const conversationItems = [eligible, image];
    equal(
      eligibleReferenceMaterials(
        eligibilityArgs({
          materialItems: conversationItems,
          assets,
          target: "reference-conversation",
          capabilities: { filesIn: true, imagesIn: false },
          modelSupportsVision: false,
        }),
      ).map(({ item }) => item.id).join(","),
      "eligible",
      "a Conversation lists images only when Images In is enabled",
    );
    equal(
      eligibleReferenceMaterials(
        eligibilityArgs({
          materialItems: conversationItems,
          assets,
          target: "reference-conversation",
          capabilities: { filesIn: false, imagesIn: true },
        }),
      ).length,
      0,
      "a Conversation lists no file Material without Files In",
    );
    equal(
      eligibleReferenceMaterials(
        eligibilityArgs({
          materialItems: conversationItems,
          assets,
          target: "reference-conversation",
          capabilities: { filesIn: true, imagesIn: true },
          modelSupportsVision: false,
        }),
      ).map(({ item }) => item.id).join(","),
      "eligible,image",
      "a Conversation image does not require the Single prompt vision gate",
    );
    assert(
      referenceMaterialEmptyMessage("reference-prompt").startsWith("No Materials are eligible"),
      "the Single prompt empty state explains that nothing is eligible",
    );
    assert(
      referenceMaterialEmptyMessage("reference-conversation").includes("Images In"),
      "the Conversation empty state names the Files In / Images In capability rule",
    );
    assert(
      !referenceMaterialEmptyMessage("reference-prompt").endsWith("."),
      "the empty-state interface copy carries no terminal full stop",
    );
  }

  console.log("Preview shape, truncation and honest empty states");
  {
    const document = referenceMaterialPreview({
      item: { title: "Eligible brief" },
      asset: asset(1, { sizeBytes: 1536 }),
    });
    equal(document.title, "Eligible brief", "the preview shows the Material title");
    equal(document.kind, "document", "a text-bearing file previews as a document");
    equal(document.kindLabel, "Document", "the kind label is sentence case");
    equal(document.filename, "brief.md", "the preview carries the filename");
    equal(document.mimeType, "text/markdown", "the preview carries the MIME type");
    equal(document.sizeLabel, "1.5 KB", "the preview carries the formatted size");
    equal(
      document.meta,
      "Document · brief.md · text/markdown · 1.5 KB",
      "the metadata line carries kind, filename, MIME type and size",
    );
    equal(
      document.excerpt,
      "# Brief\n\nThe supporting brief body.",
      "a document preview renders its extracted text",
    );
    equal(document.excerptTruncated, false, "a short body is not marked truncated");
    equal(document.imageUrl, null, "a document has no image thumbnail");
    equal(document.emptyMessage, null, "a document with text has no empty message");

    const longText = "a".repeat(REFERENCE_MATERIAL_EXCERPT_LIMIT + 25);
    const longPreview = referenceMaterialPreview({
      item: { title: "Long brief" },
      asset: asset(2, { extractedText: longText }),
    });
    equal(
      longPreview.excerpt?.length,
      REFERENCE_MATERIAL_EXCERPT_LIMIT,
      "the extracted-text excerpt is truncated at the default limit",
    );
    equal(longPreview.excerptTruncated, true, "a truncated excerpt is marked shortened");
    equal(
      referenceMaterialPreview({
        item: { title: "Short limit" },
        asset: asset(2, { extractedText: "abcdef" }),
        excerptLimit: 3,
      }).excerpt,
      "abc",
      "the excerpt limit is injectable for deterministic shaping",
    );

    const emptyDocument = referenceMaterialPreview({
      item: { title: "Scanned PDF" },
      asset: asset(3, { filename: "scan.pdf", mimeType: "application/pdf", extractedText: null }),
    });
    equal(emptyDocument.excerpt, null, "a document with no extracted text has no excerpt");
    equal(
      emptyDocument.emptyMessage,
      "No extracted text is available for this file",
      "a document with no extracted text gets an honest empty state",
    );

    const imageWithUrl = referenceMaterialPreview({
      item: { title: "Site photo" },
      asset: asset(4, {
        filename: "site.png",
        mimeType: "image/png",
        sizeBytes: 2048,
        extractedText: null,
      }),
      assetUrl: "https://example.test/signed/site.png",
    });
    equal(imageWithUrl.kind, "image", "an image Asset previews as an image");
    equal(imageWithUrl.kindLabel, "Image", "the image kind label is sentence case");
    equal(
      imageWithUrl.imageUrl,
      "https://example.test/signed/site.png",
      "an image thumbnail uses the signed Asset URL",
    );
    equal(imageWithUrl.excerpt, null, "an image has no extracted-text excerpt");
    equal(imageWithUrl.emptyMessage, null, "an image with a thumbnail has no empty message");
    equal(
      imageWithUrl.meta,
      "Image · site.png · image/png · 2.0 KB",
      "an image preview still carries kind, filename, MIME type and size",
    );

    const imageWithoutUrl = referenceMaterialPreview({
      item: { title: "Site photo" },
      asset: asset(5, {
        filename: "site.png",
        mimeType: "image/png",
        extractedText: null,
      }),
    });
    equal(imageWithoutUrl.imageUrl, null, "an image without a signed URL has no thumbnail");
    equal(
      imageWithoutUrl.emptyMessage,
      "No preview image is available for this file",
      "an image without a signed Asset URL gets an honest empty state",
    );

    equal(formatReferenceMaterialBytes(512), "512 B", "small sizes format as bytes");
    equal(formatReferenceMaterialBytes(1536), "1.5 KB", "kilobyte sizes share the product's one-decimal format");
    equal(formatReferenceMaterialBytes(2 * 1024 * 1024), "2.0 MB", "megabyte sizes keep one decimal");
    equal(
      formatReferenceMaterialBytes(Number.NaN),
      "Unknown size",
      "a malformed size is reported honestly",
    );
  }

  console.log("Attached Material ids");
  {
    const attachments: ReferenceTurnAttachment[] = [
      { id: "upload:9", source: "upload", assetId: 9 },
      { id: "material:a", source: "material", materialItemId: "a" },
      { id: "material:b", source: "material", materialItemId: "b" },
    ];
    equal(
      attachedReferenceMaterialIds(attachments).join(","),
      "a,b",
      "only forwarded Material ids are read from the stored attachment shapes",
    );
    equal(attachedReferenceMaterialIds([]).length, 0, "no attachments yield no attached ids");
  }
}

suite("reference-material-picker", async () => {
  await main();
});

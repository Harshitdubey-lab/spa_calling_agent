import { Router } from "express";
import multer from "multer";
import { AdminRole, DocumentSourceType, PublishStatus } from "@prisma/client";
import { z } from "zod";
import { getPrisma } from "../db/prisma";
import {
  requireAuth,
  requireRole,
  type AuthenticatedRequest,
} from "../security/auth";
import { writeAuditLog } from "../security/audit";
import {
  extractKeywords,
  extractTextFromFile,
  importKnowledgeDocument,
  publishKnowledgeDocument,
  sanitizeKnowledgeText,
} from "../services/knowledge";

const router = Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
});

router.get("/", requireAuth, async (req: AuthenticatedRequest, res) => {
  const prisma = getPrisma();
  const [documents, faqs] = await Promise.all([
    prisma.knowledgeDocument.findMany({
      where: { spaId: req.auth!.spaId },
      orderBy: { createdAt: "desc" },
    }),
    prisma.fAQ.findMany({
      where: { spaId: req.auth!.spaId },
      orderBy: { createdAt: "desc" },
    }),
  ]);
  res.json({ documents, faqs });
});

router.post(
  "/import",
  requireAuth,
  requireRole(AdminRole.OWNER, AdminRole.MANAGER),
  upload.single("file"),
  async (req: AuthenticatedRequest, res) => {
    try {
      let sourceType: DocumentSourceType = DocumentSourceType.TEXT;
      let rawContent = "";
      let title = String(req.body?.title || "Uploaded Knowledge");

      if (req.file) {
        const extracted = await extractTextFromFile({
          buffer: req.file.buffer,
          filename: req.file.originalname,
          mimeType: req.file.mimetype,
        });
        sourceType = extracted.sourceType;
        rawContent = extracted.rawText;
        if (!req.body?.title) title = req.file.originalname;
      } else {
        const parsed = z
          .object({
            title: z.string().min(2),
            sourceType: z.enum(["CSV", "TEXT", "PDF", "MANUAL"]).default("TEXT"),
            content: z.string().min(3),
          })
          .safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({ error: parsed.error.flatten() });
          return;
        }
        title = parsed.data.title;
        sourceType = parsed.data.sourceType as DocumentSourceType;
        rawContent = parsed.data.content;
      }

      const document = await importKnowledgeDocument({
        spaId: req.auth!.spaId,
        title,
        sourceType,
        rawContent,
        uploadedById: req.auth!.userId,
      });

      await writeAuditLog({
        spaId: req.auth!.spaId,
        actorUserId: req.auth!.userId,
        actorType: "ADMIN",
        action: "KNOWLEDGE_IMPORTED",
        resourceType: "KnowledgeDocument",
        resourceId: document.id,
      });

      res.status(201).json({ document });
    } catch (error) {
      res.status(400).json({
        error:
          error instanceof Error
            ? error.message
            : "Knowledge import failed",
      });
    }
  }
);

router.post(
  "/publish",
  requireAuth,
  requireRole(AdminRole.OWNER, AdminRole.MANAGER),
  async (req: AuthenticatedRequest, res) => {
    const parsed = z
      .object({
        documentId: z.string().min(1),
        extractedJson: z
          .object({
            services: z.array(z.any()).default([]),
            faqs: z.array(z.any()).default([]),
            facts: z.array(z.string()).default([]),
          })
          .optional(),
      })
      .safeParse(req.body);

    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }

    try {
      const result = await publishKnowledgeDocument({
        spaId: req.auth!.spaId,
        documentId: parsed.data.documentId,
        approvedExtracted: parsed.data.extractedJson as never,
      });

      await writeAuditLog({
        spaId: req.auth!.spaId,
        actorUserId: req.auth!.userId,
        actorType: "ADMIN",
        action: "KNOWLEDGE_PUBLISHED",
        resourceType: "KnowledgeDocument",
        resourceId: parsed.data.documentId,
      });

      res.json(result);
    } catch (error) {
      res.status(400).json({
        error:
          error instanceof Error ? error.message : "Failed to publish document",
      });
    }
  }
);

router.post(
  "/faqs",
  requireAuth,
  requireRole(AdminRole.OWNER, AdminRole.MANAGER),
  async (req: AuthenticatedRequest, res) => {
    const parsed = z
      .object({
        question: z.string().min(3),
        answer: z.string().min(3),
        category: z.string().default("General"),
        language: z.string().default("all"),
        publish: z.boolean().default(true),
      })
      .safeParse(req.body);

    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }

    const prisma = getPrisma();
    const faq = await prisma.fAQ.create({
      data: {
        spaId: req.auth!.spaId,
        question: sanitizeKnowledgeText(parsed.data.question),
        answer: sanitizeKnowledgeText(parsed.data.answer),
        category: parsed.data.category,
        keywords: extractKeywords(
          `${parsed.data.question} ${parsed.data.answer}`
        ),
        language: parsed.data.language,
        status: parsed.data.publish
          ? PublishStatus.PUBLISHED
          : PublishStatus.DRAFT,
      },
    });
    res.status(201).json({ faq });
  }
);

export default router;

// src/lib/validation.js
import { z } from "zod";
import {
  screenshotLimitMessage,
  screenshotsWithinLimit,
} from "./screenshotLayout.mjs";

// ==================== PROJECT SCHEMAS ====================

const contentSectionSchema = z.object({
  id: z.string().optional(),
  // Named case-study section (Problem, My part, Result, Learned). A section
  // with a kind gets its heading from the translations, not from `title`.
  kind: z.enum(['problem', 'my_part', 'result', 'learned']).optional(),
  title: z.string().max(100).optional().default(''),
  title_ar: z.string().max(100).optional().default(''),
  content: z.string().max(50000).optional().default(''),
  content_ar: z.string().max(50000).optional().default(''),
  order: z.number().optional()
}).superRefine((section, ctx) => {
  // An empty section is a placeholder, not an error: the editor promises
  // "leave it empty and the section does not show", and the renderer hides
  // body-less sections. Arabic-only content is equally valid — it shows on
  // /ar and stays hidden on the English page. The only incomplete shape
  // left is a custom section with a body but no title in either language,
  // which would render with a meaningless fallback heading.
  const hasBody = Boolean(section.content?.trim() || section.content_ar?.trim());
  const hasTitle = Boolean(section.title?.trim() || section.title_ar?.trim());
  if (!section.kind && hasBody && !hasTitle) {
    ctx.addIssue({
      code: 'custom',
      message: 'Section title is required (English or Arabic)',
      path: ['title'],
    });
  }
});

const optionalHttpUrl = (message) =>
  z
    .string()
    .refine((val) => {
      if (val === "") return true;
      try {
        const parsed = new URL(val);
        return (parsed.protocol === "http:" || parsed.protocol === "https:") && Boolean(parsed.hostname);
      } catch {
        return false;
      }
    }, { message })
    .optional()
    .nullable();

const addDateOrderRefinement = (schema) =>
  schema.superRefine((data, ctx) => {
    if (!data?.start_date || !data?.end_date) return;
    const startMs = Date.parse(data.start_date);
    const endMs = Date.parse(data.end_date);
    if (Number.isFinite(startMs) && Number.isFinite(endMs) && endMs < startMs) {
      ctx.addIssue({
        code: "custom",
        message: "End date must be on or after start date",
        path: ["end_date"],
      });
    }
  });

const projectBaseSchema = z.object({
  title: z
    .string()
    .min(3, "Title must be at least 3 characters")
    .max(200, "Title must be less than 200 characters"),
  title_ar: z
    .string()
    .max(200, "Arabic title must be less than 200 characters")
    .optional()
    .nullable()
    .or(z.literal("")),
  description: z
    .string()
    .min(10, "Description must be at least 10 characters")
    .max(2000, "Description must be less than 2000 characters"),
  description_ar: z
    .string()
    .max(2000, "Arabic description must be less than 2000 characters")
    .optional()
    .nullable()
    .or(z.literal("")),
  category: z
    .string()
    .min(1, "Category is required")
    .max(50, "Category must be less than 50 characters"),
  content_sections: z
    .array(contentSectionSchema)
    .max(50, 'A project can include at most 50 sections.')
    .superRefine((sections, ctx) => {
      // One named section per kind (the editor already prevents duplicates;
      // the schema now agrees instead of accepting 50 copies of "problem").
      const seen = new Set();
      sections.forEach((section, index) => {
        if (!section.kind) return;
        if (seen.has(section.kind)) {
          ctx.addIssue({
            code: 'custom',
            message: `Duplicate "${section.kind}" section`,
            path: [index, 'kind'],
          });
        }
        seen.add(section.kind);
      });
    })
    .optional()
    .default([]),
  client: z
    .string()
    .max(100, "Client name must be less than 100 characters")
    .optional()
    .nullable(),
  client_ar: z
    .string()
    .max(100, "Arabic client name must be less than 100 characters")
    .optional()
    .nullable()
    .or(z.literal("")),
  role: z.string().max(120).optional().nullable().or(z.literal("")),
  role_ar: z.string().max(120).optional().nullable().or(z.literal("")),
  project_type: z.string().max(100).optional().nullable().or(z.literal("")),
  start_date: z.string().optional().nullable().or(z.literal("")),
  end_date: z.string().optional().nullable().or(z.literal("")),
  published_at: z.string().optional().nullable(),
  technologies: z.array(z.string()).optional().default([]),
  demo_url: optionalHttpUrl("Invalid demo URL (must start with http:// or https://)"),
  repository_url: optionalHttpUrl("Invalid repository URL (must start with http:// or https://)"),
  publishing_status: z
    .enum(["draft", "in_progress", "published", "archived"])
    .default("draft"),
  featured: z.boolean().default(false),
  home_placement: z.enum(['list', 'strip']).optional().nullable().or(z.literal('')),
  home_order: z
    .number({ message: "Home order must be a whole number" })
    .int("Home order must be a whole number")
    .optional()
    .nullable(),
  visibility: z.enum(["public", "private", "password"]).default("public"),
  tags: z.array(z.string()).optional().default([]),
  meta_title: z
    .string()
    .max(70, "Meta title should be under 70 characters")
    .optional()
    .nullable(),
  meta_title_ar: z
    .string()
    .max(70, "Arabic meta title should be under 70 characters")
    .optional()
    .nullable()
    .or(z.literal("")),
  meta_description: z
    .string()
    .max(160, "Meta description should be under 160 characters")
    .optional()
    .nullable(),
  meta_description_ar: z
    .string()
    .max(160, "Arabic meta description should be under 160 characters")
    .optional()
    .nullable()
    .or(z.literal("")),
  hero_images: z.any().optional(),
  // Strings and {url, layout, caption, caption_ar, alt, alt_ar} objects
  // both stay valid. Only the length is capped, and a missing or
  // non-array value is left alone.
  screenshots: z
    .any()
    .optional()
    .superRefine((value, ctx) => {
      if (!screenshotsWithinLimit(value)) {
        ctx.addIssue({
          code: "custom",
          message: screenshotLimitMessage(),
        });
      }
    }),
});

export const projectSchema = addDateOrderRefinement(projectBaseSchema);

export const projectCreateSchema = addDateOrderRefinement(
  projectBaseSchema.extend({
    title: z.string().min(3, "Title is required").max(200, "Title must be less than 200 characters"),
    description: z.string().min(10, "Description is required").max(2000, "Description must be less than 2000 characters"),
    category: z.string().min(1, "Category is required").max(50, "Category must be less than 50 characters"),
  }),
);

export const projectUpdateSchema = addDateOrderRefinement(projectBaseSchema.partial());

const projectDraftBaseSchema = projectBaseSchema.partial().extend({
  title: z.string().trim().min(1, "Title is required to save a draft").max(200, "Title must be less than 200 characters"),
  description: z.string().max(2000, "Description must be less than 2000 characters").optional().nullable().or(z.literal("")),
  category: z.string().max(50, "Category must be less than 50 characters").optional().nullable().or(z.literal("")),
});

export const projectDraftSchema = addDateOrderRefinement(projectDraftBaseSchema);

const projectDraftUpdateSchema = addDateOrderRefinement(projectDraftBaseSchema.partial());

// ==================== AUTH SCHEMAS ====================

export const loginSchema = z.object({
  email: z.string().email("Please enter a valid email address"),
  password: z.string().min(6, "Password must be at least 6 characters"),
});

// Public sign-up is disabled. Accounts are created in the Supabase dashboard.

// ==================== VALIDATION HELPERS ====================

/**
 * Validate data against a schema and return result
 * @param {z.ZodSchema} schema - Zod schema to validate against
 * @param {object} data - Data to validate
 * @returns {{ success: boolean, data?: object, errors?: object }}
 */
export const validate = (schema, data) => {
  try {
    const validated = schema.parse(data);
    return { success: true, data: validated };
  } catch (error) {
    const issues = Array.isArray(error?.issues)
      ? error.issues
      : Array.isArray(error?.errors)
        ? error.errors
        : null;
    if ((error instanceof z.ZodError || issues) && issues) {
      const errors = {};
      issues.forEach((err) => {
        const path = Array.isArray(err.path) ? err.path.join(".") : "";
        const key = path || "_error";
        if (!errors[key]) errors[key] = err.message;
      });
      return { success: false, errors };
    }
    // Handle non-ZodError or malformed ZodError
    const message = error?.message || "Validation failed";
    return { success: false, errors: { _error: message } };
  }
};

/**
 * Safe parse - returns null instead of throwing
 * @param {z.ZodSchema} schema - Zod schema
 * @param {object} data - Data to validate
 * @returns {object|null}
 */
export const safeParse = (schema, data) => {
  const result = schema.safeParse(data);
  return result.success ? result.data : null;
};

/**
 * Validate a project payload exactly as the save service will, so the
 * editor can reject it BEFORE uploading any images (#140: a validation
 * failure after upload orphaned files in storage and retry re-uploaded).
 * Returns { success, error?, errors? } in the service's shape.
 */
export const validateProjectPayload = (projectData, { isEditing = false, isDraft } = {}) => {
  if (!screenshotsWithinLimit(projectData?.screenshots)) {
    const message = screenshotLimitMessage();
    return { success: false, error: message, errors: { screenshots: message } };
  }
  const draft = typeof isDraft === "boolean" ? isDraft : projectData?.publishing_status === "draft";
  const schema = draft
    ? (isEditing ? projectDraftUpdateSchema : projectDraftSchema)
    : (isEditing ? projectUpdateSchema : projectCreateSchema);
  const validation = validate(schema, projectData);
  if (!validation.success) {
    return {
      success: false,
      error: Object.values(validation.errors)[0],
      errors: validation.errors,
    };
  }
  return { success: true };
};

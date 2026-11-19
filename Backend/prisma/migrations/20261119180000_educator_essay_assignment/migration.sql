-- Additive: new Educator Hub generation type for essay assignments.
ALTER TYPE "EducatorGenerationType" ADD VALUE IF NOT EXISTS 'ESSAY_ASSIGNMENT';

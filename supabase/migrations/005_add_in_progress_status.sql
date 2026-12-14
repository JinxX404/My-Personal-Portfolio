-- Complete fix for publishing_status - run this in Supabase SQL Editor
--
-- Fresh-database fix (#142/#146 scratch replay): 001 creates no
-- publishing_status check constraint, so on a fresh database the
-- string_agg below matches zero rows, EXECUTE gets NULL, and the whole
-- migration fails ("query string argument of EXECUTE is null") before
-- the constraint in step 2 is added. It only worked live because a
-- drift constraint already existed. Guard the EXECUTE and make step 2
-- re-runnable; behaviour on the live database is unchanged.

-- 1. First find and drop constraints (none on a fresh database)
DO $$
DECLARE
  stmt text;
BEGIN
  SELECT string_agg(
      'ALTER TABLE projects DROP CONSTRAINT IF EXISTS ' || conname || ';',
      ' '
    )
    INTO stmt
    FROM pg_constraint
    WHERE conrelid = 'projects'::regclass
    AND contype = 'c'
    AND conname LIKE '%publishing_status%';
  IF stmt IS NOT NULL THEN
    EXECUTE stmt;
  END IF;
END $$;

-- 2. Add the new constraint
ALTER TABLE projects
DROP CONSTRAINT IF EXISTS projects_publishing_status_valid;
ALTER TABLE projects
ADD CONSTRAINT projects_publishing_status_valid
CHECK (publishing_status IN ('draft', 'in_progress', 'review', 'approved', 'published', 'archived'));

-- 3. Update RLS policy (drop first if exists, then create)
DROP POLICY IF EXISTS "Public can view published projects" ON projects;
DROP POLICY IF EXISTS "Public can view published and in-progress projects" ON projects;
CREATE POLICY "Public can view published and in-progress projects"
  ON projects FOR SELECT
  USING (publishing_status IN ('published', 'in_progress') AND visibility = 'public');
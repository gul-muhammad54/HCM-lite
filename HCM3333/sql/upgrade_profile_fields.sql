-- Run once in Supabase SQL Editor: richer employee records
ALTER TABLE employees ADD COLUMN IF NOT EXISTS gender TEXT CHECK (gender IN ('male','female','other'));
ALTER TABLE employees ADD COLUMN IF NOT EXISTS dob DATE;
ALTER TABLE employees ADD COLUMN IF NOT EXISTS cnic TEXT CHECK (cnic ~ '^[0-9]{13}$');
ALTER TABLE employees ADD COLUMN IF NOT EXISTS emergency_name TEXT;
ALTER TABLE employees ADD COLUMN IF NOT EXISTS emergency_phone TEXT;
ALTER TABLE employees ADD COLUMN IF NOT EXISTS employment_type TEXT DEFAULT 'full_time'
  CHECK (employment_type IN ('full_time','part_time','contract','intern'));
CREATE UNIQUE INDEX IF NOT EXISTS employees_cnic_key ON employees (cnic) WHERE cnic IS NOT NULL;

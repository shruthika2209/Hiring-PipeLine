-- Run this to add APPLICANT role to existing database
ALTER TYPE user_role ADD VALUE IF NOT EXISTS 'APPLICANT';

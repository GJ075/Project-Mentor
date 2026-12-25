SELECT 'CREATE DATABASE project_mentor_test OWNER mentor'
WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'project_mentor_test')\gexec

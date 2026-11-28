import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";

// Supabase project credentials (copy both from the dashboard: Connect button)
const SUPABASE_URL = "https://qydjaldtnzjpveubmrrg.supabase.co";
const SUPABASE_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InF5ZGphbGR0bnpqcHZldWJtcnJnIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTI4NjQzODgsImV4cCI6MjEwODQ0MDM4OH0.od8by95GL8iHGconQhFQL0W1xEViDQ0xWfCHNS5VvxE";

// Supabase client instance banaya
const supabase = createClient(SUPABASE_URL, SUPABASE_KEY);

export default supabase;
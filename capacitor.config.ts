import type { CapacitorConfig } from '@capacitor/cli';

const supabaseUrl =
  process.env.VITE_SUPABASE_URL || 'https://hffzasmetykuwaxbimlj.supabase.co';
const supabaseAnonKey =
  process.env.VITE_SUPABASE_ANON_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImhmZnphc21ldHlrdXdheGJpbWxqIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTI1MDg3MzYsImV4cCI6MjEwODA4NDczNn0.zoSP5AaKsyivY4IMWxlrNAsZTZxzR2Bslp4WaLa4KpY';

const config: CapacitorConfig = {
  appId: 'com.miguel.loveletter',
  appName: 'Our love story',
  webDir: 'dist',
  plugins: {
    CalendarReminderSync: {
      supabaseUrl,
      supabaseAnonKey,
    },
  },
};

export default config;

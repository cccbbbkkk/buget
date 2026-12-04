// Datele de conectare la proiectul Supabase. Ambele valori sunt publice prin constructie:
// accesul la date este protejat de login si de politicile de acces pe rand din baza de date
// (supabase/migrations). Cheia secreta si parola bazei NU se pun niciodata aici.
window.Buget = window.Buget || {};
window.Buget.config = {
  supabaseUrl: 'https://fineaomkamoztacjfnxw.supabase.co',
  supabaseKey: 'sb_publishable_yP64CcrPxp-H-AYZIXIC9g_RpHehCE1'
};

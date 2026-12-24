// Package seed makes up two businesses with leads that look real enough to try
// the reports on. What it plants on purpose is written down in docs/seed-design.md.
package seed

import "time"

type source struct {
	name, kind string
	share      float64
	// win multiplies the chance of winning.
	win float64
}

type partner struct {
	name  string
	share float64
	// slow multiplies the time until the first contact.
	slow float64
}

type profile struct {
	name, slug  string
	owner       person
	viewer      person
	share       float64
	idPrefix    string
	sources     []source
	partners    []partner
	campaign    campaign
	baseWin     float64
	firstReply  time.Duration
	stageGap    time.Duration
	value       float64
	valueSpread float64
	// Values are rounded to this many rupiah.
	valueStep int64
	weekday   [7]float64
	hour      [24]float64
}

type person struct{ name, email string }

// campaign multiplies the leads of one source for a while.
type campaign struct {
	source    string
	startsAgo int
	days      int
	times     float64
}

var profiles = []profile{
	{
		name: "Renovasi Rapi", slug: "demo-renovasi-rapi", share: 0.4, idPrefix: "RR",
		owner:  person{"Sari Wulandari", "pemilik@renovasi.example"},
		viewer: person{"Maria Simbolon", "akuntan@renovasi.example"},
		sources: []source{
			{"WhatsApp", "whatsapp", 0.34, 1.05},
			{"Formulir situs", "website", 0.24, 1.0},
			{"Iklan Instagram", "ads", 0.27, 0.45},
			{"Rekomendasi pelanggan", "referral", 0.15, 1.7},
		},
		partners: []partner{
			{"Tukang Pak Darma", 0.31, 0.8},
			{"CV Griya Tertata", 0.27, 1.0},
			{"Bangun Selaras", 0.23, 5.5},
			{"Rumah Kayu Jati", 0.19, 0.9},
		},
		campaign: campaign{source: "Iklan Instagram", startsAgo: 131, days: 24, times: 5},
		baseWin:  0.17, firstReply: 95 * time.Minute, stageGap: 6 * 24 * time.Hour,
		value: 18_500_000, valueSpread: 0.9, valueStep: 50_000,
		weekday: [7]float64{0.8, 1.25, 1.15, 1.05, 1.0, 0.95, 0.9},
		hour:    [24]float64{1, 0, 0, 0, 0, 1, 2, 4, 7, 10, 10, 9, 7, 8, 8, 8, 8, 8, 9, 13, 15, 12, 7, 3},
	},
	{
		name: "Biliar 88", slug: "demo-biliar-88", share: 0.6, idPrefix: "B88",
		owner:  person{"Budi Santoso", "pemilik@biliar.example"},
		viewer: person{"Rina Marpaung", "kasir@biliar.example"},
		sources: []source{
			{"WhatsApp", "whatsapp", 0.46, 1.1},
			{"Google Maps", "website", 0.29, 1.0},
			{"Iklan TikTok", "ads", 0.17, 0.5},
			{"Teman member", "referral", 0.08, 1.35},
		},
		partners: []partner{
			{"Cabang Dago", 0.42, 0.9},
			{"Cabang Buah Batu", 0.35, 1.0},
			{"Cabang Cimahi", 0.23, 3.5},
		},
		campaign: campaign{source: "Iklan TikTok", startsAgo: 74, days: 16, times: 6},
		baseWin:  0.38, firstReply: 14 * time.Minute, stageGap: 5 * time.Hour,
		value: 165_000, valueSpread: 0.5, valueStep: 5_000,
		weekday: [7]float64{1.35, 0.7, 0.7, 0.8, 0.9, 1.25, 1.5},
		hour:    [24]float64{5, 2, 1, 0, 0, 0, 0, 1, 1, 2, 4, 5, 6, 6, 6, 7, 9, 11, 14, 17, 18, 16, 12, 8},
	},
}

// speedEffect is how much a quick or slow first contact changes the chance of
// winning.
func speedEffect(wait time.Duration) float64 {
	switch {
	case wait < 15*time.Minute:
		return 1.3
	case wait < time.Hour:
		return 1.1
	case wait < 4*time.Hour:
		return 0.9
	case wait < 24*time.Hour:
		return 0.6
	}
	return 0.35
}

var (
	firstNames = []string{"Agus", "Ayu", "Bagus", "Bambang", "Citra", "Darmawan", "Dewi", "Dian", "Eko", "Fajar", "Fitri", "Gilang", "Hendra", "Indah", "Joko", "Kartika", "Lestari", "Made", "Maya", "Nadia", "Nyoman", "Putri", "Rahmat", "Ratna", "Rizal", "Siti", "Taufik", "Tri", "Wahyu", "Yulia"}
	lastNames  = []string{"Anggraini", "Firmansyah", "Ginting", "Gunawan", "Halim", "Handayani", "Hidayat", "Hutagalung", "Kurniawan", "Kusuma", "Lubis", "Maulana", "Nasution", "Nugroho", "Permana", "Pratama", "Prasetyo", "Ramadhan", "Saputra", "Setiawan", "Siregar", "Sukmawati", "Suryani", "Susanto", "Utami", "Wibowo", "Wijaya", "Yulianti"}
)

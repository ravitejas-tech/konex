package handlers

import "testing"

func TestVpiLabelBands(t *testing.T) {
	cases := []struct {
		score float64
		label string
	}{
		{80.99, "High"},
		{81, "Excellent"},
		{61, "High"},
		{41, "Moderate"},
		{21, "Low"},
		{20.99, "Very Low"},
	}
	for _, test := range cases {
		if got := vpiLabel(test.score); got != test.label {
			t.Errorf("vpiLabel(%v) = %q, want %q", test.score, got, test.label)
		}
	}
}

func TestRoundVPIScoreMatchesPythonDecimalRounding(t *testing.T) {
	for _, test := range []struct {
		score float64
		want  float64
	}{
		{1.005, 1},
		{2.675, 2.67},
		{12.345, 12.35},
	} {
		if got := roundVPIScore(test.score); got != test.want {
			t.Errorf("roundVPIScore(%v) = %v, want %v", test.score, got, test.want)
		}
	}
}

func TestCalculateVPIUsesActiveQuestionsAndCapsCategory(t *testing.T) {
	result := calculateVPI(
		[]vpiCategory{
			{ID: "inactive", Name: "Inactive", MaxScore: 30, SortOrder: 0, Active: false},
			{ID: "cat-a", Name: "A", MaxScore: 10, SortOrder: 1, Active: true},
			{ID: "cat-b", Name: "B", MaxScore: 100, SortOrder: 2, Active: true},
		},
		[]vpiQuestion{
			{ID: "q-a1", CategoryID: "cat-a", Active: true},
			{ID: "q-a2", CategoryID: "cat-a", Active: true},
			{ID: "q-disabled", CategoryID: "cat-a", Active: false},
			{ID: "q-b", CategoryID: "cat-b", Active: true},
		},
		[]vpiOption{
			{ID: "o-a1", ScoreValue: 7.125},
			{ID: "o-a2", ScoreValue: 8},
			{ID: "o-disabled", ScoreValue: 100},
			{ID: "o-b", ScoreValue: 12.345},
		},
		[]vpiAnswer{
			{QuestionID: "q-a1", OptionID: "o-a1"},
			{QuestionID: "q-a2", OptionID: "o-a2"},
			{QuestionID: "q-disabled", OptionID: "o-disabled"},
			{QuestionID: "q-b", OptionID: "o-b"},
		},
	)

	if result.TotalScore != 22.34 {
		t.Fatalf("total score = %v, want 22.34", result.TotalScore)
	}
	if result.Label != "Low" {
		t.Fatalf("label = %q, want Low", result.Label)
	}
	if len(result.CategoryScores) != 2 {
		t.Fatalf("category scores = %d entries, want 2", len(result.CategoryScores))
	}
	if result.CategoryScores[0].CategoryID != "cat-a" || result.CategoryScores[0].Obtained != 10 {
		t.Errorf("first category score = %+v, want capped cat-a score of 10", result.CategoryScores[0])
	}
	if result.CategoryScores[1].CategoryID != "cat-b" || result.CategoryScores[1].Obtained != 12.35 {
		t.Errorf("second category score = %+v, want rounded cat-b score of 12.35", result.CategoryScores[1])
	}
}

func TestCalculateVPIRoundsCategoryDisplayAndTotalSeparately(t *testing.T) {
	result := calculateVPI(
		[]vpiCategory{
			{ID: "a", MaxScore: 1, SortOrder: 1, Active: true},
			{ID: "b", MaxScore: 1, SortOrder: 2, Active: true},
		},
		[]vpiQuestion{
			{ID: "qa", CategoryID: "a", Active: true},
			{ID: "qb", CategoryID: "b", Active: true},
		},
		[]vpiOption{
			{ID: "oa", ScoreValue: 0.004},
			{ID: "ob", ScoreValue: 0.004},
		},
		[]vpiAnswer{
			{QuestionID: "qa", OptionID: "oa"},
			{QuestionID: "qb", OptionID: "ob"},
		},
	)
	if result.TotalScore != 0.01 {
		t.Fatalf("total score = %v, want 0.01", result.TotalScore)
	}
	for _, category := range result.CategoryScores {
		if category.Obtained != 0 {
			t.Errorf("category score = %v, want 0", category.Obtained)
		}
	}
}

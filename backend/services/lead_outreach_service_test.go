package services

import "testing"

func TestLeadOutreachPriorityMatchesQualificationRules(t *testing.T) {
	for _, test := range []struct {
		tag       string
		priority  string
		qualified bool
	}{
		{tag: "", qualified: false},
		{tag: "Cold - High Priority", qualified: false},
		{tag: "Hot", priority: "high", qualified: true},
		{tag: "HIGH PRIORITY", priority: "high", qualified: true},
		{tag: "Warm", priority: "medium", qualified: true},
		{tag: "Medium", qualified: false},
	} {
		gotPriority, gotQualified := leadOutreachPriority(test.tag)
		if gotPriority != test.priority || gotQualified != test.qualified {
			t.Errorf("leadOutreachPriority(%q) = (%q, %v), want (%q, %v)",
				test.tag, gotPriority, gotQualified, test.priority, test.qualified)
		}
	}
}

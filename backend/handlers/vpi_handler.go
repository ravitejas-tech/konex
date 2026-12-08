package handlers

import (
	"database/sql"
	"errors"
	"fmt"
	"math"
	"net/http"
	"sort"
	"strconv"
	"time"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tools/router"
)

type vpiAnswer struct {
	QuestionID string `json:"question_id"`
	OptionID   string `json:"option_id"`
}

type vpiEvaluationRequest struct {
	Answers []vpiAnswer `json:"answers"`
}

type vpiCategory struct {
	ID        string
	Name      string
	MaxScore  float64
	SortOrder int
	Active    bool
}

type vpiQuestion struct {
	ID         string
	CategoryID string
	Active     bool
}

type vpiOption struct {
	ID         string
	QuestionID string
	ScoreValue float64
}

type vpiCategoryScore struct {
	CategoryID   string  `json:"category_id"`
	CategoryName string  `json:"category_name"`
	MaxScore     float64 `json:"max_score"`
	Obtained     float64 `json:"obtained_score"`
}

type vpiEvaluationResult struct {
	TotalScore     float64            `json:"total_score"`
	Label          string             `json:"label"`
	CategoryScores []vpiCategoryScore `json:"category_scores"`
}

func vpiLabel(score float64) string {
	switch {
	case score >= 81:
		return "Excellent"
	case score >= 61:
		return "High"
	case score >= 41:
		return "Moderate"
	case score >= 21:
		return "Low"
	default:
		return "Very Low"
	}
}

func roundVPIScore(score float64) float64 {
	rounded, err := strconv.ParseFloat(strconv.FormatFloat(score, 'f', 2, 64), 64)
	if err != nil {
		panic(fmt.Sprintf("round VPI score %v: %v", score, err))
	}
	return rounded
}

func calculateVPI(
	categories []vpiCategory,
	questions []vpiQuestion,
	options []vpiOption,
	answers []vpiAnswer,
) vpiEvaluationResult {
	optionScores := make(map[string]float64, len(options))
	for _, option := range options {
		optionScores[option.ID] = option.ScoreValue
	}
	questionOptions := make(map[string]string, len(answers))
	for _, answer := range answers {
		questionOptions[answer.QuestionID] = answer.OptionID
	}

	sort.Slice(categories, func(i, j int) bool {
		return categories[i].SortOrder < categories[j].SortOrder
	})
	questionsByCategory := make(map[string][]vpiQuestion, len(categories))
	for _, question := range questions {
		if question.Active {
			questionsByCategory[question.CategoryID] = append(questionsByCategory[question.CategoryID], question)
		}
	}

	result := vpiEvaluationResult{CategoryScores: make([]vpiCategoryScore, 0, len(categories))}
	for _, category := range categories {
		if !category.Active {
			continue
		}
		rawScore := 0.0
		for _, question := range questionsByCategory[category.ID] {
			if optionID, ok := questionOptions[question.ID]; ok {
				rawScore += optionScores[optionID]
			}
		}
		capped := math.Min(rawScore, category.MaxScore)
		result.TotalScore += capped
		capped = roundVPIScore(capped)
		result.CategoryScores = append(result.CategoryScores, vpiCategoryScore{
			CategoryID: category.ID, CategoryName: category.Name,
			MaxScore: category.MaxScore, Obtained: capped,
		})
	}
	result.TotalScore = roundVPIScore(result.TotalScore)
	result.Label = vpiLabel(result.TotalScore)
	return result
}

func RegisterVPIRoutes(app core.App) {
	app.OnServe().BindFunc(func(e *core.ServeEvent) error {
		group := e.Router.Group("/api/vpi")
		group.POST("/leads/{leadId}/evaluate", evaluateLeadVPI).Bind(apis.RequireAuth("users"))
		group.GET("/leads/{leadId}/score", getLeadVPIScore).Bind(apis.RequireAuth("users"))
		group.GET("/leads/{leadId}/answers", getLeadVPIAnswers).Bind(apis.RequireAuth("users"))
		return e.Next()
	})
}

func evaluateLeadVPI(e *core.RequestEvent) error {
	if err := RequireUserModule(e, "leads"); err != nil {
		return err
	}
	leadID := e.Request.PathValue("leadId")
	if _, err := e.App.FindRecordById("leads", leadID); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return e.NotFoundError("Lead not found.", err)
		}
		return e.InternalServerError("Failed to find lead.", err)
	}

	var request vpiEvaluationRequest
	if err := e.BindBody(&request); err != nil {
		return e.BadRequestError("Invalid VPI evaluation request.", err)
	}

	var result vpiEvaluationResult
	err := e.App.RunInTransaction(func(txApp core.App) error {
		for _, answer := range request.Answers {
			if answer.QuestionID == "" || answer.OptionID == "" {
				return e.BadRequestError("Each answer must include question_id and option_id.", nil)
			}
			if _, err := txApp.FindRecordById("vpi_questions", answer.QuestionID); err != nil {
				if errors.Is(err, sql.ErrNoRows) {
					return e.BadRequestError(fmt.Sprintf("Question %q was not found.", answer.QuestionID), err)
				}
				return fmt.Errorf("find VPI question: %w", err)
			}
			option, err := txApp.FindRecordById("vpi_options", answer.OptionID)
			if err != nil {
				if errors.Is(err, sql.ErrNoRows) {
					return e.BadRequestError(fmt.Sprintf("Option %q was not found.", answer.OptionID), err)
				}
				return fmt.Errorf("find VPI option: %w", err)
			}
			if option.GetString("question") != answer.QuestionID {
				return e.BadRequestError(fmt.Sprintf("Option %q does not belong to question %q.", answer.OptionID, answer.QuestionID), nil)
			}

			existing, err := txApp.FindFirstRecordByFilter(
				"lead_vpi_answers",
				"lead = {:lead} && question = {:question}",
				dbx.Params{"lead": leadID, "question": answer.QuestionID},
			)
			if err != nil && !errors.Is(err, sql.ErrNoRows) {
				return fmt.Errorf("find existing VPI answer: %w", err)
			}
			if errors.Is(err, sql.ErrNoRows) {
				collection, err := txApp.FindCollectionByNameOrId("lead_vpi_answers")
				if err != nil {
					return fmt.Errorf("find VPI answer collection: %w", err)
				}
				existing = core.NewRecord(collection)
			}
			existing.Set("lead", leadID)
			existing.Set("question", answer.QuestionID)
			existing.Set("option", answer.OptionID)
			if err := txApp.Save(existing); err != nil {
				return fmt.Errorf("save VPI answer: %w", err)
			}
		}

		categories, err := loadVPICategories(txApp)
		if err != nil {
			return err
		}
		questions, err := txApp.FindAllRecords("vpi_questions")
		if err != nil {
			return fmt.Errorf("load VPI questions: %w", err)
		}
		options, err := txApp.FindAllRecords("vpi_options")
		if err != nil {
			return fmt.Errorf("load VPI options: %w", err)
		}
		result = calculateVPI(categories, toVPIQuestions(questions), toVPIOptions(options), request.Answers)

		catScores := ""
		for i, score := range result.CategoryScores {
			if i > 0 {
				catScores += ","
			}
			catScores += fmt.Sprintf("%s:%g", score.CategoryID, score.Obtained)
		}
		scoreRecord, err := txApp.FindFirstRecordByFilter("lead_vpi_scores", "lead = {:lead}", dbx.Params{"lead": leadID})
		if err != nil && !errors.Is(err, sql.ErrNoRows) {
			return fmt.Errorf("find existing VPI score: %w", err)
		}
		if errors.Is(err, sql.ErrNoRows) {
			collection, err := txApp.FindCollectionByNameOrId("lead_vpi_scores")
			if err != nil {
				return fmt.Errorf("find VPI score collection: %w", err)
			}
			scoreRecord = core.NewRecord(collection)
		}
		scoreRecord.Set("lead", leadID)
		scoreRecord.Set("total_score", result.TotalScore)
		scoreRecord.Set("category_scores", catScores)
		scoreRecord.Set("evaluated_at", time.Now().UTC().Format(time.RFC3339Nano))
		if err := txApp.Save(scoreRecord); err != nil {
			return fmt.Errorf("save VPI score: %w", err)
		}
		return nil
	})
	if err != nil {
		var apiErr *router.ApiError
		if errors.As(err, &apiErr) {
			return err
		}
		return e.InternalServerError("Failed to evaluate VPI.", err)
	}

	return e.JSON(http.StatusOK, result)
}

func getLeadVPIScore(e *core.RequestEvent) error {
	if err := RequireUserModule(e, "leads"); err != nil {
		return err
	}
	leadID := e.Request.PathValue("leadId")
	if _, err := e.App.FindRecordById("leads", leadID); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return e.NotFoundError("Lead not found.", err)
		}
		return e.InternalServerError("Failed to find lead.", err)
	}
	if _, err := e.App.FindFirstRecordByFilter("lead_vpi_scores", "lead = {:lead}", dbx.Params{"lead": leadID}); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return e.NotFoundError("No VPI evaluation found for this lead.", err)
		}
		return e.InternalServerError("Failed to find VPI score.", err)
	}

	answerRecords, err := e.App.FindRecordsByFilter("lead_vpi_answers", "lead = {:lead}", "", 0, 0, dbx.Params{"lead": leadID})
	if err != nil {
		return e.InternalServerError("Failed to load VPI answers.", err)
	}
	answers := make([]vpiAnswer, 0, len(answerRecords))
	for _, record := range answerRecords {
		answers = append(answers, vpiAnswer{QuestionID: record.GetString("question"), OptionID: record.GetString("option")})
	}
	result, err := buildVPIResult(e.App, answers)
	if err != nil {
		return e.InternalServerError("Failed to reconstruct VPI score.", err)
	}
	return e.JSON(http.StatusOK, result)
}

func getLeadVPIAnswers(e *core.RequestEvent) error {
	if err := RequireUserModule(e, "leads"); err != nil {
		return err
	}
	leadID := e.Request.PathValue("leadId")
	records, err := e.App.FindRecordsByFilter("lead_vpi_answers", "lead = {:lead}", "", 0, 0, dbx.Params{"lead": leadID})
	if err != nil {
		return e.InternalServerError("Failed to load VPI answers.", err)
	}
	answers := make([]vpiAnswer, 0, len(records))
	for _, record := range records {
		answers = append(answers, vpiAnswer{QuestionID: record.GetString("question"), OptionID: record.GetString("option")})
	}
	return e.JSON(http.StatusOK, answers)
}

func buildVPIResult(app core.App, answers []vpiAnswer) (vpiEvaluationResult, error) {
	categories, err := loadVPICategories(app)
	if err != nil {
		return vpiEvaluationResult{}, err
	}
	questions, err := app.FindAllRecords("vpi_questions")
	if err != nil {
		return vpiEvaluationResult{}, fmt.Errorf("load VPI questions: %w", err)
	}
	options, err := app.FindAllRecords("vpi_options")
	if err != nil {
		return vpiEvaluationResult{}, fmt.Errorf("load VPI options: %w", err)
	}
	return calculateVPI(categories, toVPIQuestions(questions), toVPIOptions(options), answers), nil
}

func loadVPICategories(app core.App) ([]vpiCategory, error) {
	records, err := app.FindAllRecords("vpi_categories")
	if err != nil {
		return nil, fmt.Errorf("load VPI categories: %w", err)
	}
	categories := make([]vpiCategory, 0, len(records))
	for _, record := range records {
		categories = append(categories, vpiCategory{
			ID: record.Id, Name: record.GetString("name"), MaxScore: record.GetFloat("max_score"),
			SortOrder: record.GetInt("sort_order"), Active: record.GetBool("is_active"),
		})
	}
	return categories, nil
}

func toVPIQuestions(records []*core.Record) []vpiQuestion {
	questions := make([]vpiQuestion, 0, len(records))
	for _, record := range records {
		questions = append(questions, vpiQuestion{
			ID: record.Id, CategoryID: record.GetString("category"), Active: record.GetBool("is_active"),
		})
	}
	return questions
}

func toVPIOptions(records []*core.Record) []vpiOption {
	options := make([]vpiOption, 0, len(records))
	for _, record := range records {
		options = append(options, vpiOption{
			ID: record.Id, QuestionID: record.GetString("question"), ScoreValue: record.GetFloat("score_value"),
		})
	}
	return options
}

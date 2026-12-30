"""Held-out questions, written from the PDFs and frozen before the system saw them. Do not tune against these."""
from build_questions import Q, ask, calc, none, validate

Q.clear()
ask("NCT00923936", "What minimum life expectancy is required?", r"Life expectancy > 6 months", r"6 months|six months")
ask("NCT00923936", "What haemoglobin level is needed to be eligible?", r"Hemoglobin > 9 g/dl", r"\b9\b")
ask("NCT00967369", "What baseline haemoglobin is required?", r"hemoglobin ≥ ?8 g/dL", r"\b8\b")
ask("NCT01572480", "What is the carfilzomib dose after one dose-level reduction?", r"One level dose reduction.{0,90}27 mg/m2", r"27")
ask("NCT02155647", "What life expectancy must a subject have to enter the trial?", r"life expectancy of more than 12 weeks", r"12 weeks|twelve weeks")
ask("NCT02155647", "After how many subjects does the futility interim analysis take place in Part A?", r"interim analysis for futility after 20 subjects|futility.{0,80}20 subjects", r"\b20\b|twenty")
ask("NCT02272790", "What response rates are assumed under the null and alternative hypotheses?", r"null hypothesis of an ORR of 10% versus an alternative hypothesis with an ORR of 30%", r"10 ?%.*30 ?%")
ask("NCT02411591", "What 3-month PFS rate does the Part B null hypothesis assume?", r"true 3-month PFS rate is 50%", r"50 ?%")
ask("NCT02513472", "What ORR is assumed for the historical control?", r"historical control is assumed to be 30%|historical.{0,60}30%", r"30 ?%")
ask("NCT02843074", "How many patients are needed to test the hypothesis about IFR, and with what power?", r"48 patients are required in order to have 85% power", r"48")
ask("NCT02843074", "How long after the last dose must contraception continue?", r"28 days following (the )?last dose", r"28 days")
ask("NCT02879617", "What life expectancy is required for inclusion?", r"Life expectancy of greater than 12 weeks", r"12 weeks|twelve weeks")
ask(None, "In the afuresertib trial, in what ratio are patients randomized?", r"randomi[sz]ed.{0,40}2:1", r"2 ?: ?1")
ask(None, "In the trial of avelumab for Merkel cell carcinoma, what dose is given?", r"avelumab.{0,120}10 mg/kg|10 mg/kg.{0,120}avelumab", r"10 mg/kg")
none("NCT02155647", "How many subjects had died by the end of the study?")
none("NCT02272790", "What dose of pembrolizumab do patients receive?")
none("NCT00967369", "What is the name of the patient advocacy group that funded this trial?")
none("NCT04374630", "What was the hazard ratio for progression-free survival in the final results of this trial?")
none(None, "Calculate a Simon two-stage design with a null response rate of 15%.")
calc("Give me a Simon two-stage design: null response 20%, target response 40%.", "simon_two_stage", {"optimal": [3, 13, 12, 43], "minimax": [4, 18, 10, 33]})

if __name__ == "__main__":
    validate(Q, "questions_new.json")

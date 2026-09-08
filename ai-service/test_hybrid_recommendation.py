from main import build_hybrid_recommendation


test_cases = [
    {
        "name": "clear plumbing request",
        "text": "I need an urgent plumber in Parramatta because my pipe is leaking",
        "expected_method": "hybrid",
        "expected_provider_id": "SP002",
        "needs_clarification": False
    },
    {
        "name": "clear electrical request",
        "text": "My electrical socket in Burwood has stopped working",
        "expected_method": "hybrid",
        "expected_provider_id": "SP003",
        "needs_clarification": False
    },
    {
        "name": "semantic fallback for painting",
        "text": "The bedroom walls need a fresh coat of colour",
        "expected_method": "semantic_fallback",
        "expected_provider_id": "SP006",
        "needs_clarification": False
    }
]


passed_cases = 0

for index, case in enumerate(test_cases, start=1):
    result = build_hybrid_recommendation(case["text"])
    recommendations = result["recommendations"]
    first_provider_id = recommendations[0]["id"] if recommendations else None

    passed = (
        result["method"] == case["expected_method"]
        and result["needs_clarification"] == case["needs_clarification"]
        and first_provider_id == case["expected_provider_id"]
    )

    if passed:
        passed_cases += 1
        print(f"Test {index} ({case['name']}): PASS")
    else:
        print(f"Test {index} ({case['name']}): FAIL")
        print("Expected method:", case["expected_method"])
        print("Actual method:  ", result["method"])
        print("Expected provider:", case["expected_provider_id"])
        print("Actual provider:  ", first_provider_id)
        print("Needs clarification:", result["needs_clarification"])


print()
print(f"Passed: {passed_cases}/{len(test_cases)}")

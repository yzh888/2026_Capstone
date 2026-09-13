from main import (
    detect_service_category,
    detect_urgency,
    detect_location,
    detect_budget,
    detect_preferred_time
)


test_cases = [
    {
        "text": "I need an urgent plumber in Parramatta tomorrow. Budget is $250.",
        "category": "Plumbing",
        "urgency": "High",
        "location": "Parramatta",
        "budget": 250.0,
        "preferred_time": "Tomorrow"
    },
    {
        "text": "I need house cleaning in Chatswood this weekend. Budget is $120.",
        "category": "Cleaning",
        "urgency": "Normal",
        "location": "Chatswood",
        "budget": 120.0,
        "preferred_time": "This Weekend"
    },
    {
        "text": "Please fix an electrical socket in Burwood ASAP. My budget is $180.",
        "category": "Electrical",
        "urgency": "High",
        "location": "Burwood",
        "budget": 180.0,
        "preferred_time": None
    },
    {
        "text": "I need a plumber in Sydney in the morning. Budget is $300.",
        "category": "Plumbing",
        "urgency": "Normal",
        "location": "Sydney",
        "budget": 300.0,
        "preferred_time": "Morning"
    },
    {
        "text": "I need a painter in Strathfield tomorrow afternoon.",
        "category": "Other",
        "urgency": "Normal",
        "location": "Strathfield",
        "budget": None,
        "preferred_time": "Tomorrow"
    }
]


passed_cases = 0

for index, case in enumerate(test_cases, start=1):
    actual_result = {
        "category": detect_service_category(case["text"]),
        "urgency": detect_urgency(case["text"]),
        "location": detect_location(case["text"]),
        "budget": detect_budget(case["text"]),
        "preferred_time": detect_preferred_time(case["text"])
    }

    expected_result = {
        "category": case["category"],
        "urgency": case["urgency"],
        "location": case["location"],
        "budget": case["budget"],
        "preferred_time": case["preferred_time"]
    }

    if actual_result == expected_result:
        passed_cases += 1
        print(f"Test {index}: PASS")
    else:
        print(f"Test {index}: FAIL")
        print("Expected:", expected_result)
        print("Actual:  ", actual_result)


accuracy = passed_cases / len(test_cases) * 100

print()
print(f"Passed: {passed_cases}/{len(test_cases)}")
print(f"Accuracy: {accuracy:.1f}%")
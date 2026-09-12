import time

from embeddings import semantic_search


# 测试问题以及人工标注的正确服务商
test_cases = [
    {
        "query": "My kitchen tap is dripping and needs to be repaired",
        "relevant_provider_ids": ["SP001", "SP002"]
    },
    {
        "query": "I need a local pipe repair service in Parramatta",
        "relevant_provider_ids": ["SP002"]
    },
    {
        "query": "The power socket in my house has stopped working",
        "relevant_provider_ids": ["SP003"]
    },
    {
        "query": "I need someone to deep clean my apartment",
        "relevant_provider_ids": ["SP004", "SP005"]
    },
    {
        "query": "My office in the Inner West needs regular cleaning",
        "relevant_provider_ids": ["SP005"]
    },
    {
        "query": "I need someone to paint my bedroom walls",
        "relevant_provider_ids": ["SP006"]
    }
]


# 初始化统计变量
top_1_correct = 0
total_recall_at_3 = 0
total_latency = 0


# 依次执行每一个测试
for index, case in enumerate(test_cases, start=1):
    start_time = time.perf_counter()

    results = semantic_search(
        query=case["query"],
        top_k=3
    )

    elapsed_time = time.perf_counter() - start_time
    total_latency += elapsed_time

    # 提取语义搜索返回的服务商 ID
    returned_ids = [
        provider["id"]
        for provider in results
    ]

    # 转换成集合，方便比较
    relevant_ids = set(case["relevant_provider_ids"])
    returned_id_set = set(returned_ids)

    # 检查第一名是否正确
    if returned_ids and returned_ids[0] in relevant_ids:
        top_1_correct += 1
        top_1_status = "PASS"
    else:
        top_1_status = "FAIL"

    # 计算 Recall@3
    retrieved_relevant_ids = relevant_ids.intersection(
        returned_id_set
    )

    recall_at_3 = (
        len(retrieved_relevant_ids)
        / len(relevant_ids)
    )

    total_recall_at_3 += recall_at_3

    # 输出当前测试的详细结果
    print(f"Test {index}")
    print(f"Query: {case['query']}")
    print(f"Expected IDs: {case['relevant_provider_ids']}")
    print(f"Returned IDs: {returned_ids}")
    print(f"Top-1: {top_1_status}")
    print(f"Recall@3: {recall_at_3:.2f}")
    print(f"Latency: {elapsed_time * 1000:.2f} ms")
    print()


# 计算全部测试的整体结果
number_of_tests = len(test_cases)

top_1_accuracy = (
    top_1_correct
    / number_of_tests
    * 100
)

average_recall_at_3 = (
    total_recall_at_3
    / number_of_tests
    * 100
)

average_latency = (
    total_latency
    / number_of_tests
    * 1000
)


# 输出最终评估报告
print("Semantic Search Evaluation")
print("--------------------------")
print(f"Test cases: {number_of_tests}")
print(f"Top-1 Accuracy: {top_1_accuracy:.1f}%")
print(f"Average Recall@3: {average_recall_at_3:.1f}%")
print(f"Average Latency: {average_latency:.2f} ms")
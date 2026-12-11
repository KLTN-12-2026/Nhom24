# Báo cáo đánh giá AI (T8)

- Provider: `gemini`; embedding `gemini-embedding-001` 768 chiều.
- Dữ liệu: 15 hồ sơ × 40 tin (10 tin seed + 30 tin bổ sung), 66 nhãn khác 0 (nhãn 0-3; cặp không có trong `gold.csv` = 0).
- "Phù hợp" khi tính P@3/R@5 là nhãn ≥ 2; NDCG@5 dùng độ lợi 2^nhãn − 1; Spearman tính trên 40 tin của từng hồ sơ rồi lấy trung bình.
- Embedding: 55 văn bản, 55 lấy từ cache, 0 tính mới (0 request).

## 1. So sánh cấu hình (ablation)

| Cấu hình | P@3 | R@5 | NDCG@5 | Spearman |
|---|---|---|---|---|
| Chỉ skill | 0.644 | 0.967 | 0.919 | 0.631 |
| Chỉ embedding (cosine thô) | 0.667 | 0.950 | 0.956 | 0.490 |
| Công thức đầy đủ (hằng số hiện hành) | 0.667 | 0.950 | 0.930 | 0.479 |
| Công thức đầy đủ (đề xuất floor=0.3, range=0.45) | 0.644 | 0.967 | 0.922 | 0.637 |

## 2. Hiệu chỉnh SEMANTIC_FLOOR / SEMANTIC_RANGE

Cosine thô: min 0.703, trung bình 0.777, max 0.964.

| Nhãn gold | Số cặp | Cosine trung bình |
|---|---|---|
| 0 | 534 | 0.766 |
| 1 | 32 | 0.824 |
| 2 | 13 | 0.854 |
| 3 | 21 | 0.930 |

| Cấu hình | P@3 | R@5 | NDCG@5 | Spearman | floor / range |
|---|---|---|---|---|---|
| v1.8 (tạm) | 0.667 | 0.950 | 0.930 | 0.479 | 0.7 / 0.2 |
| Hiện hành trong constants.js | 0.667 | 0.950 | 0.930 | 0.479 | 0.7 / 0.2 |
| Tối ưu (dò lưới) | 0.644 | 0.967 | 0.922 | 0.637 | 0.3 / 0.45 |

5 điểm tốt nhất của lưới (cột "bão hòa" = tỷ lệ cặp có semantic = 1; gần 100% nghĩa là thành phần semantic mất tác dụng phân biệt):

| floor | range | P@3 | NDCG@5 | Spearman | bão hòa |
|---|---|---|---|---|---|
| 0.3 | 0.45 | 0.644 | 0.922 | 0.637 | 74.5% |
| 0.4 | 0.35 | 0.644 | 0.922 | 0.637 | 74.5% |
| 0.5 | 0.25 | 0.644 | 0.922 | 0.637 | 74.5% |
| 0.3 | 0.05 | 0.644 | 0.921 | 0.637 | 100.0% |
| 0.3 | 0.1 | 0.644 | 0.921 | 0.637 | 100.0% |

Mục tiêu dò lưới: NDCG@5 + 0.5·Spearman (trung bình theo hồ sơ), floor 0.30–0.90 (bước 0.02), range 0.05–0.60 (bước 0.05); hòa thì chọn range lớn hơn.

Kiểm tra chéo (tối ưu trên một nửa hồ sơ, đo trên nửa còn lại):

| Tối ưu trên | floor / range | NDCG@5 (tối ưu) | NDCG@5 (hiện hành) | NDCG@5 (v1.8) |
|---|---|---|---|---|
| Hồ sơ lẻ (P01, P03...) → đo hồ sơ chẵn | 0.3 / 0.45 | 0.946 | 0.954 | 0.954 |
| Hồ sơ chẵn → đo hồ sơ lẻ | 0.3 / 0.5 | 0.901 | 0.910 | 0.910 |

**Kết luận hằng số semantic:** không đủ bằng chứng để đổi hằng số: điểm tốt nhất của lưới làm semantic bão hòa (vô hiệu hóa thành phần này) và/hoặc không tốt hơn trên phần kiểm tra chéo (NDCG@5 hiện hành 0.930). Giữ floor=0.7, range=0.2.

## 3. Hiệu chỉnh ngưỡng nhãn

Ánh xạ nhãn gold → nhãn hệ thống: 3 → excellent, 2 → good, 1 → fair, 0 → low. Đo recall từng lớp, độ chính xác cân bằng và tỷ lệ lệch tối đa 1 bậc.

| Cấu hình | Ngưỡng fair / good / excellent | Recall low | Recall fair | Recall good | Recall excellent | Balanced acc | Lệch ≤ 1 bậc |
|---|---|---|---|---|---|---|---|
| v1.8 (floor/range cũ) | 50 / 65 / 80 | 96.3% | 31.3% | 30.8% | 100.0% | 64.6% | 99.5% |
| Ngưỡng hiện hành + floor/range hiện hành | 50 / 65 / 80 | 96.3% | 31.3% | 30.8% | 100.0% | 64.6% | 99.5% |
| Ngưỡng tối ưu (dò lưới) + floor/range hiện hành | 40 / 60 / 90 | 86.5% | 50.0% | 61.5% | 95.2% | 73.3% | 99.2% |

Ma trận nhầm lẫn của ngưỡng tối ưu (hàng = gold, cột = dự đoán low/fair/good/excellent):

```
low         462   67    5    0
fair          7   16    9    0
good          0    2    8    3
excellent     0    0    1   20
```

## 4. Parser CV

Bỏ qua (chưa bật --parser). Chạy `npm run eval -- --parser` (5 lượt gọi LLM, có cache).


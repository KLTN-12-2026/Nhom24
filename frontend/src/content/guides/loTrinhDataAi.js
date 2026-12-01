export default {
  slug: 'lo-trinh-data-ai',
  title: 'Lộ trình bước vào mảng Dữ liệu và AI',
  summary: 'Phân biệt các vai trò Data Analyst, Data Engineer và ML Engineer, kèm thứ tự học và dự án nên làm cho từng hướng.',
  tag: 'Lộ trình nghề',
  publishedAt: '2026-09-10',
  sections: [
    {
      heading: 'Chọn hướng trước khi chọn công cụ',
      body: [
        'Mảng dữ liệu và AI gồm nhiều vai trò khác nhau, và tên gọi trong các tin tuyển dụng không phải lúc nào cũng thống nhất. Hiểu ba hướng chính sẽ giúp bạn khỏi học lan man:',
        {
          ul: [
            'Phân tích dữ liệu (Data Analyst): trả lời câu hỏi kinh doanh bằng dữ liệu, làm báo cáo và biểu đồ, cần SQL, bảng tính, công cụ trực quan hóa và khả năng trình bày.',
            'Kỹ sư dữ liệu (Data Engineer): xây dựng đường ống thu thập, làm sạch và lưu trữ dữ liệu để người khác dùng, gần với lập trình backend, cần SQL sâu, Python, hiểu về kho dữ liệu và điều phối tác vụ.',
            'Học máy và AI (ML Engineer, AI Engineer): xây dựng và đưa mô hình vào sản phẩm, cần Python, thống kê, nền tảng học máy, và ngày càng cần kỹ năng làm việc với các mô hình ngôn ngữ qua API.',
          ],
        },
        'Nếu bạn chưa chắc, bắt đầu từ phân tích dữ liệu là lựa chọn an toàn, vì phần nền tảng (SQL, thống kê cơ bản, Python) dùng được cho cả hai hướng còn lại.',
      ],
    },
    {
      heading: 'Giai đoạn 1: nền tảng chung',
      body: [
        'SQL là kỹ năng quan trọng nhất và xuất hiện ở hầu hết các tin. Hãy luyện SELECT với điều kiện, nhóm và tổng hợp, JOIN nhiều bảng, truy vấn con và hàm cửa sổ. Tiếp theo là Python với các thư viện pandas để xử lý bảng và NumPy cho tính toán mảng; học cách đọc dữ liệu, làm sạch giá trị thiếu, gộp bảng và tính toán theo nhóm.',
        'Về toán và thống kê, bạn cần hiểu trung bình, trung vị, độ lệch chuẩn, phân phối, tương quan, kiểm định giả thuyết ở mức cơ bản và sai lệch khi lấy mẫu. Không cần học mọi thứ trước khi bắt đầu thực hành, nhưng hiểu sai thống kê sẽ dẫn đến kết luận sai.',
      ],
    },
    {
      heading: 'Hướng phân tích dữ liệu',
      body: [
        'Học một công cụ trực quan hóa như Power BI, Tableau hoặc Looker Studio và thư viện biểu đồ trong Python. Quan trọng hơn công cụ là chọn đúng loại biểu đồ cho câu hỏi và kể được câu chuyện từ số liệu: vấn đề là gì, dữ liệu cho thấy điều gì, đề xuất hành động nào. Hãy hiểu một số chỉ số kinh doanh phổ biến trong lĩnh vực bạn nhắm tới.',
        'Dự án gợi ý: phân tích một bộ dữ liệu công khai về lĩnh vực bạn quan tâm, đưa ra ba phát hiện và một đề xuất, trình bày dưới dạng bảng điều khiển hoặc báo cáo ngắn.',
      ],
    },
    {
      heading: 'Hướng kỹ sư dữ liệu',
      body: [
        'Ngoài SQL và Python, hãy học mô hình hóa dữ liệu cho kho dữ liệu, quy trình trích xuất, biến đổi và nạp dữ liệu, một công cụ điều phối như Airflow, và cách làm việc với tệp cột như Parquet. Làm quen một dịch vụ đám mây bất kỳ cũng như Docker.',
        'Dự án gợi ý: dựng đường ống tự động lấy dữ liệu từ một API công khai mỗi ngày, làm sạch, lưu vào cơ sở dữ liệu, có kiểm tra chất lượng dữ liệu và thông báo khi lỗi.',
      ],
    },
    {
      heading: 'Hướng học máy và AI',
      body: [
        'Sau nền tảng chung, học các thuật toán học máy cổ điển: hồi quy, cây quyết định, rừng ngẫu nhiên, phân cụm, và cách đánh giá mô hình với tập huấn luyện, tập kiểm tra, độ chính xác, độ phủ, F1. Hiểu hiện tượng quá khớp và rò rỉ dữ liệu, vì đây là hai lỗi thường gặp nhất của người mới. Thư viện scikit-learn là điểm bắt đầu tốt; sau đó có thể học PyTorch cho mạng nơ-ron.',
        'Trong sản phẩm thực tế, nhiều bài toán ngày nay được giải bằng cách gọi mô hình ngôn ngữ qua API, kết hợp tìm kiếm theo vector và viết lời nhắc cẩn thận. Hãy học cách đánh giá chất lượng đầu ra bằng một bộ dữ liệu kiểm tra nhỏ do chính bạn gán nhãn, thay vì chỉ thử vài ví dụ rồi kết luận.',
        'Dự án gợi ý: bài toán phân loại hoặc dự đoán trên dữ liệu công khai với quy trình đánh giá rõ ràng; hoặc một ứng dụng nhỏ dùng mô hình ngôn ngữ để trích xuất thông tin từ văn bản, kèm bộ kiểm tra và ghi nhận các trường hợp mô hình sai.',
      ],
    },
    {
      heading: 'Xây dựng hồ sơ và tìm việc',
      body: [
        'Mỗi dự án nên có câu hỏi hoặc mục tiêu rõ ràng, mô tả dữ liệu và cách làm sạch, kết quả kèm giới hạn, và mã nguồn chạy lại được. Nhà tuyển dụng ở mảng này rất để ý cách bạn xử lý dữ liệu bẩn và cách bạn diễn giải kết quả, chứ không chỉ độ chính xác của mô hình.',
        'Khi tìm việc, lọc theo kỹ năng như SQL, Python hay tên công cụ trên trang Việc làm để xem mức độ yêu cầu của từng vị trí. Vị trí thực tập và fresher thường coi trọng nền tảng SQL, tư duy phân tích và khả năng giải thích rõ ràng hơn là kinh nghiệm với nhiều công cụ mới.',
      ],
    },
  ],
};

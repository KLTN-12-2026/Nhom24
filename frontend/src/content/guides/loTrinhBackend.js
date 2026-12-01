export default {
  slug: 'lo-trinh-backend',
  title: 'Lộ trình trở thành lập trình viên Backend',
  summary: 'Từ một ngôn ngữ, cơ sở dữ liệu và thiết kế API đến xác thực, kiểm thử và triển khai: các bước học và dự án cần làm.',
  tag: 'Lộ trình nghề',
  publishedAt: '2026-09-14',
  sections: [
    {
      heading: 'Backend làm gì',
      body: [
        'Lập trình viên Backend xây dựng phần chạy phía máy chủ: nhận yêu cầu từ ứng dụng web hoặc di động, kiểm tra quyền truy cập, đọc ghi cơ sở dữ liệu, thực hiện quy tắc nghiệp vụ và trả kết quả. Khi làm tốt, người dùng không để ý đến backend; khi làm kém, họ gặp lỗi, chậm trễ hoặc dữ liệu sai.',
        'Các vị trí Backend thường yêu cầu thành thạo một ngôn ngữ phổ biến như Node.js, Java, Python, C# hoặc Go. Hãy chọn một ngôn ngữ và học sâu, vì các khái niệm cốt lõi chuyển sang ngôn ngữ khác khá dễ.',
      ],
    },
    {
      heading: 'Giai đoạn 1: ngôn ngữ và nền tảng lập trình',
      body: [
        'Học cú pháp chưa đủ. Bạn cần hiểu cấu trúc dữ liệu cơ bản (mảng, bảng băm, ngăn xếp, hàng đợi), xử lý lỗi, làm việc với tệp, xử lý bất đồng bộ hoặc đa luồng tùy ngôn ngữ, và viết hàm nhỏ, dễ đọc. Làm quen Git và dòng lệnh ngay từ đầu. Luyện một số bài toán thuật toán cơ bản để quen tư duy, nhưng đừng để phần này chiếm hết thời gian học của bạn.',
      ],
    },
    {
      heading: 'Giai đoạn 2: HTTP và thiết kế API',
      body: [
        'Gần như mọi backend hiện nay giao tiếp qua HTTP. Hãy hiểu rõ phương thức, mã trạng thái, tiêu đề, thân yêu cầu dạng JSON, và cách thiết kế API kiểu REST:',
        {
          ul: [
            'Đặt tên tài nguyên nhất quán, dùng đúng phương thức GET, POST, PUT, PATCH, DELETE.',
            'Trả về mã trạng thái và cấu trúc lỗi thống nhất để phía ứng dụng dễ xử lý.',
            'Phân trang, lọc và sắp xếp cho các danh sách dài.',
            'Kiểm tra dữ liệu đầu vào ở biên của hệ thống, không tin dữ liệu từ client.',
          ],
        },
        'Xây dựng một API nhỏ với một framework như Express, Spring Boot, FastAPI hay ASP.NET để thực hành. Tài liệu hóa API bằng OpenAPI hoặc một tệp mô tả dễ đọc.',
      ],
    },
    {
      heading: 'Giai đoạn 3: cơ sở dữ liệu',
      body: [
        'Học ít nhất một cơ sở dữ liệu quan hệ như PostgreSQL hoặc MySQL và một cơ sở dữ liệu tài liệu như MongoDB để hiểu khi nào nên dùng loại nào. Với cơ sở dữ liệu quan hệ, hãy học thiết kế bảng và khóa ngoại, JOIN, chỉ mục, giao dịch. Với MongoDB, học cách mô hình hóa tài liệu, khi nào nhúng, khi nào tham chiếu, và cách dùng aggregation.',
        'Hiểu chỉ mục là điều tạo khác biệt: một truy vấn chạy tốt với một trăm bản ghi có thể chậm hẳn với một triệu bản ghi. Tập đọc kế hoạch thực thi truy vấn và đo thời gian trước và sau khi thêm chỉ mục.',
      ],
    },
    {
      heading: 'Giai đoạn 4: xác thực, bảo mật và độ tin cậy',
      body: [
        'Đây là phần phân biệt người làm đồ án với người làm sản phẩm. Hãy học băm mật khẩu đúng cách, xác thực bằng token (ví dụ JWT kèm cơ chế làm mới), phân quyền theo vai trò, giới hạn tần suất yêu cầu, và các lỗi phổ biến như tiêm câu truy vấn hay lộ dữ liệu nhạy cảm qua thông báo lỗi. Ghi nhật ký có cấu trúc, không ghi mật khẩu hay khóa bí mật vào nhật ký. Quản lý cấu hình qua biến môi trường, không đưa khóa vào mã nguồn.',
      ],
    },
    {
      heading: 'Giai đoạn 5: kiểm thử và triển khai',
      body: [
        'Viết kiểm thử cho logic nghiệp vụ và cho các điểm cuối API quan trọng, chạy với cơ sở dữ liệu tạm để không ảnh hưởng dữ liệu thật. Sau đó học đóng gói ứng dụng bằng Docker, thiết lập quy trình tích hợp liên tục chạy kiểm thử mỗi lần đẩy mã, và triển khai lên một máy chủ hoặc dịch vụ đám mây. Biết đọc nhật ký và theo dõi tình trạng dịch vụ là kỹ năng thực tế mà nhà tuyển dụng đánh giá cao.',
        'Khi hệ thống lớn lên, bạn sẽ gặp các chủ đề nâng cao như bộ nhớ đệm, hàng đợi tác vụ, tách dịch vụ và đo hiệu năng. Chưa cần học hết trước khi đi làm; hãy học khi gặp bài toán thật.',
      ],
    },
    {
      heading: 'Dự án nên có trong hồ sơ',
      body: [
        'Một dự án có giá trị thường có đủ: đăng ký và đăng nhập, ít nhất hai vai trò với quyền khác nhau, vài tài nguyên liên kết với nhau, phân trang và tìm kiếm, kiểm thử tự động, tài liệu API và hướng dẫn chạy. Ví dụ: hệ thống đặt lịch, quản lý kho, diễn đàn nhỏ, hay trang tuyển dụng. Đặt mã trên Git, viết README nêu các quyết định thiết kế và những điều bạn sẽ làm tiếp nếu có thêm thời gian.',
        'Khi ứng tuyển, hãy dùng bộ lọc kỹ năng trên trang Việc làm để xem các tin Backend đang yêu cầu gì. Nếu nhiều tin cùng nhắc một công nghệ bạn chưa biết, đó là tín hiệu tốt để đưa vào kế hoạch học tiếp theo.',
      ],
    },
  ],
};

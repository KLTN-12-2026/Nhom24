// Nội dung nguồn cho bộ dữ liệu demo cỡ lớn (generate.js). Mọi thứ ở đây là hư cấu, viết tay, không lấy từ trang web nào.
// Kỹ năng ghi bằng mã chuẩn trong src/ai/data/skillAliases.json (có test kiểm tra).

/**
 * Một vai trò: t = tên vị trí, d = tên phòng (dùng cho cấp trưởng phòng), edu = học vấn tối thiểu,
 * req = nhóm kỹ năng bắt buộc, nice = nhóm kỹ năng ưu tiên, tasks = đầu việc.
 */
const role = (t, d, edu, req, nice, tasks) => ({ t, d, edu, req: req.split(','), nice: nice.split(','), tasks });
const experienced = (r) => ({ ...r, experienced: true });

export const CATEGORIES = {
  'it-software': {
    weight: 20,
    pay: 1.2,
    major: 'Công nghệ thông tin',
    suffixes: ['Công nghệ', 'Phần mềm', 'Giải pháp Số'],
    activity: 'phát triển phần mềm và giải pháp chuyển đổi số cho doanh nghiệp vừa và nhỏ',
    roles: [
      role('Lập trình viên Backend Node.js', 'Phát triển phần mềm', 'college', 'nodejs,javascript,rest api,mongodb,git', 'typescript,docker,redis,postgresql,aws', [
        'Thiết kế và xây dựng API cho các sản phẩm web và di động', 'Tối ưu truy vấn cơ sở dữ liệu và hiệu năng dịch vụ',
        'Viết kiểm thử tự động cho các luồng nghiệp vụ quan trọng', 'Tham gia review mã và thống nhất quy chuẩn trong nhóm', 'Xử lý sự cố phát sinh trên môi trường vận hành',
      ]),
      role('Lập trình viên Frontend React', 'Phát triển phần mềm', 'college', 'react,javascript,html,css,git', 'typescript,nextjs,tailwindcss,redux,jest', [
        'Xây dựng giao diện web theo thiết kế, đảm bảo hiển thị tốt trên nhiều kích thước màn hình', 'Tách thành phần dùng chung và duy trì thư viện giao diện',
        'Kết nối API, xử lý trạng thái và lỗi một cách rõ ràng cho người dùng', 'Cải thiện tốc độ tải trang và khả năng tiếp cận', 'Phối hợp với nhóm thiết kế và backend khi lên tính năng mới',
      ]),
      role('Lập trình viên Java', 'Phát triển phần mềm', 'bachelor', 'java,spring boot,sql,rest api,git', 'microservices,kafka,docker,junit,oracle', [
        'Phát triển dịch vụ nghiệp vụ trên nền Spring Boot', 'Thiết kế mô hình dữ liệu và viết tài liệu kỹ thuật',
        'Tích hợp với hệ thống của đối tác qua API', 'Viết unit test và theo dõi chất lượng mã', 'Hỗ trợ triển khai và giám sát sau phát hành',
      ]),
      role('Lập trình viên Di động Flutter', 'Phát triển ứng dụng', 'college', 'flutter,dart,rest api,git', 'android,ios,firebase,react native', [
        'Phát triển ứng dụng di động cho cả Android và iOS', 'Làm việc với đội thiết kế để chuyển bản vẽ thành màn hình chạy được',
        'Xử lý lưu trữ cục bộ, thông báo đẩy và đồng bộ dữ liệu', 'Theo dõi lỗi sau phát hành và sửa kịp thời', 'Chuẩn bị bản dựng đưa lên cửa hàng ứng dụng',
      ]),
      role('Nhân viên Kiểm thử phần mềm', 'Đảm bảo chất lượng', 'college', 'testing,api testing,sql,attention to detail', 'automation testing,selenium,postman,cypress,jira', [
        'Phân tích yêu cầu và viết kịch bản kiểm thử', 'Thực hiện kiểm thử chức năng và hồi quy trước mỗi lần phát hành',
        'Ghi nhận lỗi rõ ràng và theo dõi đến khi xử lý xong', 'Xây dựng dần bộ kiểm thử tự động cho các luồng chính', 'Trao đổi với lập trình viên về rủi ro chất lượng',
      ]),
    ],
  },
  'it-data-ai': {
    weight: 7,
    pay: 1.3,
    major: 'Khoa học dữ liệu',
    suffixes: ['Dữ liệu', 'Phân tích', 'Công nghệ AI'],
    activity: 'xây dựng hệ thống dữ liệu, báo cáo quản trị và ứng dụng học máy cho khách hàng doanh nghiệp',
    roles: [
      role('Chuyên viên Phân tích Dữ liệu', 'Phân tích dữ liệu', 'bachelor', 'sql,excel,data analysis,data visualization', 'python,power bi,tableau,statistics', [
        'Thu thập, làm sạch và đối chiếu dữ liệu từ nhiều nguồn', 'Xây dựng báo cáo và bảng điều khiển cho các phòng ban',
        'Phân tích nguyên nhân khi chỉ số kinh doanh biến động', 'Đề xuất thử nghiệm và đo kết quả', 'Chuẩn hóa định nghĩa chỉ số dùng chung trong công ty',
      ]),
      role('Kỹ sư Dữ liệu', 'Hạ tầng dữ liệu', 'bachelor', 'python,sql,etl,data engineering', 'airflow,spark,kafka,bigquery,docker', [
        'Xây dựng và vận hành các luồng xử lý dữ liệu hằng ngày', 'Thiết kế kho dữ liệu phục vụ phân tích',
        'Theo dõi chất lượng dữ liệu và cảnh báo khi sai lệch', 'Tối ưu chi phí lưu trữ và tính toán', 'Viết tài liệu nguồn dữ liệu cho người sử dụng',
      ]),
      role('Kỹ sư Học máy', 'Trí tuệ nhân tạo', 'bachelor', 'python,machine learning,pandas,sql', 'deep learning,pytorch,nlp,llm,mlops', [
        'Chuẩn bị dữ liệu và huấn luyện mô hình cho bài toán thực tế', 'Đánh giá mô hình bằng chỉ số phù hợp và phân tích lỗi',
        'Đóng gói mô hình thành dịch vụ để hệ thống khác gọi', 'Theo dõi mô hình sau triển khai và huấn luyện lại khi cần', 'Chia sẻ kết quả thử nghiệm với nhóm sản phẩm',
      ]),
    ],
  },
  'it-infra-security': {
    weight: 4,
    pay: 1.2,
    major: 'Mạng máy tính và an toàn thông tin',
    suffixes: ['Hạ tầng Số', 'An toàn Mạng', 'Công nghệ'],
    activity: 'cung cấp dịch vụ hạ tầng, vận hành hệ thống và an toàn thông tin',
    roles: [
      role('Kỹ sư DevOps', 'Hạ tầng và vận hành', 'bachelor', 'linux,docker,ci/cd,git', 'kubernetes,terraform,aws,prometheus,ansible', [
        'Xây dựng và duy trì quy trình tích hợp, triển khai tự động', 'Quản lý môi trường chạy bằng container',
        'Thiết lập giám sát và cảnh báo cho hệ thống', 'Lên kế hoạch sao lưu và diễn tập khôi phục', 'Hỗ trợ nhóm phát triển khi gặp sự cố hạ tầng',
      ]),
      role('Nhân viên Quản trị hệ thống', 'Công nghệ thông tin', 'college', 'system administration,networking,windows server,it support', 'linux,vmware,firewall,vpn', [
        'Cài đặt và bảo trì máy chủ, mạng nội bộ', 'Cấp phát tài khoản và phân quyền theo quy định',
        'Hỗ trợ người dùng xử lý sự cố máy tính và phần mềm', 'Kiểm tra sao lưu định kỳ', 'Cập nhật bản vá cho thiết bị và máy chủ',
      ]),
      role('Chuyên viên An toàn thông tin', 'An toàn thông tin', 'bachelor', 'cybersecurity,networking,linux,owasp', 'penetration testing,iam,soc,firewall', [
        'Rà soát cấu hình và đánh giá lỗ hổng định kỳ', 'Theo dõi cảnh báo và điều tra dấu hiệu bất thường',
        'Soạn quy định sử dụng tài khoản và dữ liệu', 'Tổ chức hướng dẫn nhận biết lừa đảo cho nhân viên', 'Phối hợp khắc phục khi có sự cố',
      ]),
    ],
  },
  design: {
    weight: 6,
    pay: 0.95,
    major: 'Thiết kế đồ họa',
    suffixes: ['Sáng tạo', 'Thiết kế', 'Studio'],
    activity: 'thiết kế nhận diện thương hiệu, giao diện sản phẩm và nội dung hình ảnh',
    roles: [
      role('Nhân viên Thiết kế Đồ họa', 'Thiết kế', 'college', 'photoshop,illustrator,graphic design,creativity', 'indesign,typography,branding,after effects', [
        'Thiết kế ấn phẩm truyền thông cho chiến dịch trực tuyến và tại điểm bán', 'Giữ đúng bộ nhận diện thương hiệu',
        'Chuẩn bị file in ấn đúng quy cách', 'Đề xuất ý tưởng hình ảnh cùng nhóm nội dung', 'Lưu trữ và sắp xếp kho tư liệu thiết kế',
      ]),
      role('Nhà thiết kế Giao diện UI/UX', 'Thiết kế sản phẩm', 'college', 'figma,ui design,ux design,wireframing', 'design system,web design,ux writing,html', [
        'Phỏng vấn người dùng và phân tích luồng thao tác hiện tại', 'Vẽ khung giao diện và bản thiết kế chi tiết',
        'Xây dựng và duy trì hệ thống thiết kế', 'Bàn giao cho lập trình viên và kiểm tra bản dựng', 'Đo mức độ dễ dùng sau khi phát hành',
      ]),
      role('Nhân viên Dựng phim', 'Sản xuất nội dung', 'college', 'premiere pro,video editing,capcut,creativity', 'after effects,davinci resolve,motion graphics,photography', [
        'Dựng video ngắn và video giới thiệu sản phẩm', 'Chỉnh màu, âm thanh và phụ đề',
        'Hỗ trợ quay tại hiện trường khi cần', 'Điều chỉnh định dạng cho từng kênh đăng tải', 'Theo dõi phản hồi để cải thiện cách kể chuyện',
      ]),
    ],
  },
  marketing: {
    weight: 10,
    pay: 1,
    major: 'Marketing',
    suffixes: ['Truyền thông', 'Marketing', 'Quảng cáo'],
    activity: 'tư vấn và triển khai các chiến dịch tiếp thị số cho thương hiệu tiêu dùng',
    roles: [
      role('Chuyên viên Digital Marketing', 'Marketing', 'college', 'digital marketing,facebook ads,google ads,google analytics', 'seo,tiktok ads,performance marketing,excel', [
        'Lập kế hoạch và triển khai quảng cáo trên các nền tảng số', 'Theo dõi ngân sách, tối ưu chi phí trên mỗi khách hàng tiềm năng',
        'Thử nghiệm nhiều mẫu quảng cáo và tổng kết kết quả', 'Phối hợp với nhóm nội dung và thiết kế', 'Báo cáo hiệu quả hằng tuần',
      ]),
      role('Nhân viên Nội dung', 'Nội dung', 'college', 'content writing,content marketing,social media marketing,creativity', 'seo,canva,capcut,community management', [
        'Viết bài cho website và các trang cộng đồng của thương hiệu', 'Lên lịch nội dung theo tháng',
        'Viết kịch bản video ngắn', 'Trả lời bình luận và ghi nhận phản hồi', 'Theo dõi chỉ số tương tác để điều chỉnh',
      ]),
      role('Chuyên viên SEO', 'Marketing', 'college', 'seo,content writing,google analytics,google search console', 'ahrefs,semrush,html,wordpress', [
        'Nghiên cứu từ khóa và xây dựng cấu trúc nội dung', 'Rà soát lỗi kỹ thuật ảnh hưởng đến thứ hạng tìm kiếm',
        'Đặt đề bài và biên tập bài viết', 'Theo dõi lưu lượng tự nhiên và tỉ lệ chuyển đổi', 'Đề xuất cải tiến trang đích',
      ]),
    ],
  },
  sales: {
    weight: 14,
    pay: 0.95,
    major: 'Quản trị kinh doanh',
    suffixes: ['Thương mại', 'Phân phối', 'Dịch vụ'],
    activity: 'phân phối sản phẩm và dịch vụ tới khách hàng doanh nghiệp và cá nhân trên toàn quốc',
    roles: [
      role('Nhân viên Kinh doanh B2B', 'Kinh doanh', 'college', 'b2b sales,negotiation,communication,crm', 'lead generation,presentation,excel,english', [
        'Tìm kiếm và đánh giá khách hàng doanh nghiệp tiềm năng', 'Trình bày giải pháp, báo giá và đàm phán hợp đồng',
        'Cập nhật cơ hội bán hàng trên hệ thống quản lý khách hàng', 'Phối hợp bộ phận triển khai sau khi ký', 'Chăm sóc để khách hàng tiếp tục hợp tác',
      ]),
      role('Nhân viên Chăm sóc Khách hàng', 'Chăm sóc khách hàng', 'high_school', 'customer service,communication,problem solving', 'crm,excel,telesales,english', [
        'Tiếp nhận và giải đáp thắc mắc qua điện thoại và thư', 'Ghi nhận yêu cầu và chuyển đúng bộ phận xử lý',
        'Theo dõi đến khi khách hàng nhận được phản hồi', 'Tổng hợp vấn đề lặp lại để đề xuất cải tiến', 'Gọi hỏi thăm sau khi khách mua hàng',
      ]),
      role('Nhân viên Kinh doanh Thương mại điện tử', 'Thương mại điện tử', 'college', 'e-commerce,sales,excel,customer service', 'tiktok shop,livestream,facebook ads,shopify', [
        'Vận hành gian hàng trên các sàn thương mại điện tử', 'Lên kế hoạch khuyến mãi theo mùa',
        'Theo dõi tồn kho và phối hợp giao hàng', 'Tối ưu hình ảnh và mô tả sản phẩm', 'Phân tích doanh số theo sản phẩm',
      ]),
    ],
  },
  'finance-accounting': {
    weight: 10,
    pay: 1,
    major: 'Kế toán',
    suffixes: ['Tài chính', 'Kế toán', 'Tư vấn'],
    activity: 'cung cấp dịch vụ kế toán, thuế và tư vấn tài chính cho doanh nghiệp',
    roles: [
      role('Kế toán Tổng hợp', 'Kế toán', 'bachelor', 'accounting,tax,financial reporting,excel', 'misa,ifrs,sap,budgeting', [
        'Kiểm tra chứng từ và hạch toán các nghiệp vụ phát sinh', 'Lập báo cáo thuế và báo cáo tài chính theo kỳ',
        'Đối chiếu số liệu giữa các phần hành', 'Làm việc với kiểm toán và cơ quan thuế khi được phân công', 'Đề xuất cải tiến quy trình luân chuyển chứng từ',
      ]),
      role('Kế toán Công nợ', 'Kế toán', 'college', 'accounts receivable,accounts payable,accounting,excel', 'misa,fast accounting,erp,attention to detail', [
        'Theo dõi công nợ khách hàng và nhà cung cấp', 'Đối chiếu công nợ định kỳ và xác nhận số dư',
        'Nhắc hạn thanh toán và phối hợp thu hồi', 'Lập kế hoạch chi trả theo dòng tiền', 'Lưu hồ sơ thanh toán đầy đủ',
      ]),
      role('Chuyên viên Phân tích Tài chính', 'Tài chính', 'bachelor', 'financial analysis,budgeting,excel,financial reporting', 'power bi,risk management,investment,english', [
        'Xây dựng ngân sách năm và theo dõi thực hiện', 'Phân tích lợi nhuận theo sản phẩm và kênh bán',
        'Lập mô hình tài chính cho phương án đầu tư', 'Cảnh báo sớm rủi ro dòng tiền', 'Trình bày báo cáo quản trị cho ban điều hành',
      ]),
    ],
  },
  'hr-admin': {
    weight: 7,
    pay: 0.9,
    major: 'Quản trị nhân lực',
    suffixes: ['Nhân lực', 'Dịch vụ Doanh nghiệp', 'Tư vấn'],
    activity: 'tư vấn nhân sự, tuyển dụng và dịch vụ hành chính cho doanh nghiệp',
    roles: [
      role('Chuyên viên Tuyển dụng', 'Nhân sự', 'college', 'recruitment,communication,hr management', 'labor law,excel,negotiation,english', [
        'Trao đổi với trưởng bộ phận để làm rõ nhu cầu tuyển', 'Đăng tin, sàng lọc hồ sơ và hẹn phỏng vấn',
        'Phỏng vấn vòng đầu và tổng hợp đánh giá', 'Theo dõi tỉ lệ nhận việc và thời gian tuyển', 'Hỗ trợ người mới trong tuần đầu',
      ]),
      role('Chuyên viên Tiền lương và Phúc lợi', 'Nhân sự', 'bachelor', 'payroll,compensation,labor law,excel', 'hr management,employee relations,attention to detail,erp', [
        'Tổng hợp công và tính lương hằng tháng', 'Thực hiện thủ tục bảo hiểm và quyết toán thuế cho nhân viên',
        'Giải đáp thắc mắc về lương thưởng', 'Rà soát chính sách phúc lợi theo quy định mới', 'Lập báo cáo chi phí nhân sự',
      ]),
      role('Nhân viên Hành chính', 'Hành chính', 'college', 'administration,ms office,communication', 'secretary,excel,event management,time management', [
        'Quản lý văn phòng phẩm, thiết bị và hợp đồng dịch vụ', 'Tiếp nhận công văn và lưu trữ hồ sơ',
        'Chuẩn bị phòng họp và hoạt động nội bộ', 'Theo dõi chi phí hành chính', 'Hỗ trợ đặt vé, đặt phòng cho đoàn công tác',
      ]),
    ],
  },
  engineering: {
    weight: 9,
    pay: 1,
    major: 'Kỹ thuật cơ khí',
    suffixes: ['Cơ khí', 'Sản xuất', 'Kỹ thuật'],
    activity: 'sản xuất linh kiện, thiết bị công nghiệp và cung cấp giải pháp kỹ thuật cho nhà máy',
    roles: [
      role('Kỹ sư Cơ khí', 'Kỹ thuật', 'bachelor', 'mechanical design,solidworks,autocad', 'quality control,lean manufacturing,welding,english', [
        'Thiết kế chi tiết máy và đồ gá cho dây chuyền', 'Lập bản vẽ chế tạo và danh mục vật tư',
        'Theo dõi gia công và nghiệm thu', 'Xử lý sự cố cơ khí tại xưởng', 'Đề xuất cải tiến để giảm phế phẩm',
      ]),
      role('Kỹ sư Điện Tự động hóa', 'Kỹ thuật', 'bachelor', 'electrical engineering,plc,autocad', 'scada,iot,problem solving,english', [
        'Thiết kế tủ điện và chương trình điều khiển', 'Lắp đặt, chạy thử hệ thống tại nhà máy',
        'Bảo trì dự phòng và khắc phục lỗi dừng máy', 'Cập nhật sơ đồ điện sau khi thay đổi', 'Hướng dẫn công nhân vận hành an toàn',
      ]),
      role('Nhân viên Quản lý Chất lượng', 'Chất lượng', 'college', 'quality control,iso 9001,excel,attention to detail', 'lean manufacturing,problem solving,english', [
        'Kiểm tra nguyên liệu đầu vào và sản phẩm trên chuyền', 'Ghi nhận lỗi và phân tích nguyên nhân',
        'Theo dõi hành động khắc phục', 'Chuẩn bị hồ sơ cho đợt đánh giá chất lượng', 'Đào tạo công nhân về tiêu chuẩn mới',
      ]),
    ],
  },
  education: {
    weight: 5,
    pay: 0.85,
    major: 'Sư phạm tiếng Anh',
    suffixes: ['Giáo dục', 'Đào tạo', 'Học viện'],
    activity: 'tổ chức các chương trình đào tạo ngoại ngữ và kỹ năng cho học sinh, người đi làm',
    roles: [
      role('Giáo viên Tiếng Anh', 'Học thuật', 'bachelor', 'teaching,english,lesson planning,classroom management', 'ielts,tesol,toeic,elearning', [
        'Giảng dạy các lớp theo chương trình của trung tâm', 'Soạn giáo án và tài liệu bổ trợ',
        'Đánh giá tiến bộ và phản hồi cho phụ huynh', 'Tham gia sinh hoạt chuyên môn', 'Hỗ trợ hoạt động ngoại khóa',
      ]),
      role('Chuyên viên Phát triển Chương trình học', 'Học thuật', 'bachelor', 'lesson planning,teaching,elearning,content writing', 'powerpoint,canva,english,market research', [
        'Thiết kế khung chương trình theo độ tuổi', 'Biên soạn học liệu và bài kiểm tra',
        'Dự giờ và góp ý cho giáo viên', 'Chuyển bài giảng sang hình thức trực tuyến', 'Khảo sát người học để cải tiến',
      ]),
      role('Giáo viên Mầm non', 'Mầm non', 'college', 'early childhood education,classroom management,communication', 'first aid,creativity,teaching,english', [
        'Chăm sóc và tổ chức hoạt động cho trẻ theo lịch ngày', 'Chuẩn bị đồ dùng học tập',
        'Theo dõi sức khỏe và thói quen của trẻ', 'Trao đổi thường xuyên với phụ huynh', 'Giữ gìn lớp học an toàn, sạch sẽ',
      ]),
    ],
  },
  healthcare: {
    weight: 4,
    pay: 0.95,
    major: 'Điều dưỡng',
    suffixes: ['Y tế', 'Chăm sóc Sức khỏe', 'Dược phẩm'],
    activity: 'cung cấp dịch vụ chăm sóc sức khỏe và phân phối thiết bị y tế',
    roles: [
      role('Điều dưỡng viên', 'Điều dưỡng', 'college', 'nursing,clinical,communication', 'first aid,medical,attention to detail,english', [
        'Thực hiện y lệnh và theo dõi dấu hiệu sinh tồn', 'Hướng dẫn người bệnh chăm sóc sau thăm khám',
        'Ghi chép hồ sơ đầy đủ, đúng giờ', 'Chuẩn bị dụng cụ và đảm bảo vô khuẩn', 'Phối hợp với bác sĩ khi có diễn biến bất thường',
      ]),
      role('Dược sĩ Nhà thuốc', 'Dược', 'college', 'pharmacy,customer service,communication', 'nutrition,inventory management,excel,medical', [
        'Tư vấn sử dụng thuốc theo đơn và đúng quy định', 'Kiểm tra hạn dùng và điều kiện bảo quản',
        'Lập đơn đặt hàng bổ sung', 'Ghi sổ theo dõi thuốc kiểm soát', 'Hướng dẫn nhân viên mới tại quầy',
      ]),
      role('Nhân viên Kinh doanh Thiết bị Y tế', 'Kinh doanh', 'college', 'medical device,b2b sales,communication', 'negotiation,presentation,english,crm', [
        'Giới thiệu thiết bị tới phòng khám và cơ sở y tế', 'Chuẩn bị hồ sơ báo giá và hợp đồng',
        'Phối hợp kỹ thuật lắp đặt, hướng dẫn sử dụng', 'Theo dõi bảo hành', 'Cập nhật thông tin thị trường',
      ]),
    ],
  },
  logistics: {
    weight: 6,
    pay: 0.9,
    major: 'Logistics và quản lý chuỗi cung ứng',
    suffixes: ['Logistics', 'Vận tải', 'Kho vận'],
    activity: 'cung cấp dịch vụ kho bãi, vận chuyển và thủ tục xuất nhập khẩu',
    roles: [
      role('Nhân viên Xuất nhập khẩu', 'Xuất nhập khẩu', 'college', 'import export,logistics,english,excel', 'supply chain,negotiation,communication,erp', [
        'Chuẩn bị bộ chứng từ cho lô hàng', 'Làm việc với hãng tàu, đại lý và hải quan',
        'Theo dõi lịch trình và báo khách khi chậm', 'Kiểm soát chi phí từng lô', 'Lưu hồ sơ phục vụ kiểm tra sau thông quan',
      ]),
      role('Nhân viên Quản lý Kho', 'Kho vận', 'high_school', 'warehouse management,inventory management,excel', 'logistics,erp,teamwork,attention to detail', [
        'Quản lý nhập, xuất và sắp xếp vị trí hàng', 'Kiểm kê định kỳ và xử lý chênh lệch',
        'Điều phối ca bốc xếp', 'Giữ an toàn và vệ sinh khu vực kho', 'Lập báo cáo tồn kho hằng ngày',
      ]),
      role('Chuyên viên Thu mua', 'Cung ứng', 'bachelor', 'procurement,negotiation,excel,supply chain', 'demand planning,erp,english,communication', [
        'Tìm nguồn và đánh giá nhà cung cấp', 'So sánh báo giá và đàm phán điều khoản',
        'Theo dõi tiến độ giao hàng', 'Lập kế hoạch mua theo nhu cầu', 'Giải quyết hàng không đạt yêu cầu',
      ]),
    ],
  },
  hospitality: {
    weight: 6,
    pay: 0.8,
    major: 'Quản trị khách sạn',
    suffixes: ['Khách sạn', 'Ẩm thực', 'Bán lẻ'],
    activity: 'vận hành chuỗi cửa hàng, nhà hàng và dịch vụ lưu trú quy mô vừa',
    roles: [
      role('Nhân viên Lễ tân Khách sạn', 'Tiền sảnh', 'college', 'front office,customer service,english,communication', 'hotel management,japanese,korean,chinese', [
        'Làm thủ tục nhận và trả phòng', 'Giải đáp yêu cầu của khách trong thời gian lưu trú',
        'Quản lý đặt phòng từ nhiều kênh', 'Bàn giao ca và đối soát thu chi', 'Phối hợp buồng phòng để phòng sẵn sàng đúng giờ',
      ]),
      experienced(role('Bếp chính', 'Bếp', 'high_school', 'culinary,food and beverage,teamwork', 'inventory management,nutrition,leadership,creativity', [
        'Chế biến món theo thực đơn và định lượng', 'Kiểm soát vệ sinh an toàn thực phẩm',
        'Đặt nguyên liệu và theo dõi hao hụt', 'Phân công và hướng dẫn phụ bếp', 'Đề xuất món mới theo mùa',
      ])),
      experienced(role('Quản lý Cửa hàng', 'Vận hành cửa hàng', 'college', 'retail,leadership,customer service,inventory management', 'excel,sales,food and beverage,planning', [
        'Phân ca và theo dõi công việc của nhân viên', 'Đảm bảo hàng hóa trưng bày đúng chuẩn',
        'Theo dõi doanh thu và chi phí cửa hàng', 'Xử lý phản hồi của khách hàng', 'Tuyển và kèm cặp nhân viên mới',
      ])),
    ],
  },
};

export const CITY_WEIGHTS = [
  ['TP. Hồ Chí Minh', 40], ['Hà Nội', 34], ['Đà Nẵng', 9], ['Hải Phòng', 3], ['Bắc Ninh', 3], ['Đồng Nai', 3], ['Cần Thơ', 2],
  ['Huế', 1], ['Khánh Hòa', 1], ['Nghệ An', 1], ['Thanh Hóa', 1], ['Quảng Ninh', 1], ['Lâm Đồng', 1],
];

export const NAME_FIRST = ['Lam', 'Khải', 'Vạn', 'Nhật', 'Tâm', 'Đăng', 'Thiên', 'Bảo', 'Trí', 'Sơn', 'Ngân', 'Tường', 'Quang', 'Mộc', 'Thanh', 'Hưng', 'Vĩnh', 'Kỳ', 'Diệp', 'Hạc', 'Bích', 'Triều', 'Nguyệt', 'Phương'];
export const NAME_SECOND = ['Vân', 'Khê', 'Lâm', 'Phong', 'Hà', 'Dương', 'Linh', 'Đỉnh', 'Bách', 'Trà', 'Sương', 'Thạch', 'Hồ', 'Uyển', 'Miên', 'Đằng', 'Nhạn', 'Tùng', 'Quế', 'Giang'];

/** Tên thương hiệu / doanh nghiệp có thật: tên công ty sinh ra không được chứa các chuỗi này (so không dấu) */
export const BLOCKED_NAMES = [
  'FPT', 'Viettel', 'VNPT', 'MobiFone', 'Vingroup', 'Vinfast', 'Vinhomes', 'Vinpearl', 'Vinschool', 'Vinmec', 'Vinamilk', 'Vinacafe', 'VNG', 'Zalo', 'MoMo', 'VNPay',
  'Masan', 'WinMart', 'Hòa Phát', 'Hoa Sen', 'Thế Giới Di Động', 'Điện Máy Xanh', 'Bách Hóa Xanh', 'CellphoneS', 'Nguyễn Kim', 'Tiki', 'Shopee', 'Lazada', 'Sendo', 'Grab',
  'Gojek', 'Ahamove', 'Giao Hàng Nhanh', 'Giao Hàng Tiết Kiệm', 'Gemadept', 'Tân Cảng', 'Vietcombank', 'Vietinbank', 'BIDV', 'Agribank', 'Techcombank', 'Sacombank', 'VPBank', 'TPBank',
  'MB Bank', 'ACB', 'HDBank', 'SeABank', 'Eximbank', 'Bảo Việt', 'Prudential', 'Manulife', 'Vietnam Airlines', 'Vietjet', 'Bamboo Airways', 'Novaland', 'Sun Group', 'Đất Xanh',
  'Coteccons', 'Thaco', 'Trường Hải', 'PNJ', 'DOJI', 'SJC', 'Kinh Đô', 'Minh Long', 'An Phát', 'Tân Hiệp Phát', 'TH True', 'Sabeco', 'Habeco', 'Highlands', 'Phúc Long', 'Trung Nguyên',
  'Long Châu', 'Pharmacity', 'Hậu Giang Pharma', 'Traphaco', 'CMC', 'Rikkeisoft', 'NashTech', 'TMA', 'KMS', 'MISA', 'Sapo', 'Haravan', 'KiotViet', 'Appota', 'Gameloft',
  'Samsung', 'LG', 'Sony', 'Panasonic', 'Canon', 'Bosch', 'Siemens', 'Intel', 'Google', 'Microsoft', 'Amazon', 'Meta', 'Facebook', 'Apple', 'Oracle', 'IBM', 'SAP',
  'Toyota', 'Honda', 'Yamaha', 'Hyundai', 'Unilever', 'Nestlé', 'Coca', 'Pepsi', 'Heineken', 'DHL', 'FedEx', 'Maersk', 'Deloitte', 'KPMG', 'PwC',
];

export const FAMILY_NAMES = [
  ['Nguyễn', 38], ['Trần', 12], ['Lê', 10], ['Phạm', 7], ['Hoàng', 5], ['Huỳnh', 5], ['Phan', 5], ['Vũ', 4], ['Võ', 4], ['Đặng', 3], ['Bùi', 3], ['Đỗ', 2], ['Hồ', 2], ['Ngô', 2], ['Dương', 1], ['Lý', 1],
];
export const MIDDLE_NAMES = ['Văn', 'Thị', 'Minh', 'Ngọc', 'Quốc', 'Thanh', 'Hoàng', 'Gia', 'Đức', 'Thu', 'Khánh', 'Anh', 'Xuân', 'Hữu', 'Bảo', 'Phương'];
export const GIVEN_NAMES = [
  'An', 'Anh', 'Bình', 'Châu', 'Chi', 'Cường', 'Dũng', 'Duy', 'Giang', 'Hà', 'Hải', 'Hạnh', 'Hiếu', 'Hoa', 'Huy', 'Hương', 'Khang', 'Khoa', 'Lan', 'Linh', 'Long', 'Mai', 'Minh', 'My',
  'Nam', 'Nga', 'Ngân', 'Nhi', 'Phong', 'Phúc', 'Quân', 'Quyên', 'Sơn', 'Tâm', 'Thảo', 'Thịnh', 'Trang', 'Trinh', 'Trung', 'Tú', 'Tuấn', 'Uyên', 'Việt', 'Vy', 'Yến',
];

export const SCHOOLS = {
  college: ['Cao đẳng Kỹ nghệ Sao Mai', 'Cao đẳng Kinh tế Bến Lau', 'Cao đẳng Nghề Hải Đăng', 'Cao đẳng Công thương Đồi Thông'],
  bachelor: ['Đại học Công nghệ Lam Khê', 'Đại học Kinh tế Vạn Xuân Demo', 'Đại học Kỹ thuật Sao Mai', 'Đại học Tổng hợp Bến Lau', 'Đại học Quản lý Đồi Thông', 'Đại học Ngoại ngữ Hải Đăng'],
};

export const BENEFITS = [
  'Lương tháng 13 và thưởng theo hiệu quả công việc', 'Đóng bảo hiểm đầy đủ theo quy định', 'Bảo hiểm sức khỏe bổ sung', '12 ngày phép năm và nghỉ các ngày lễ',
  'Xét điều chỉnh lương hằng năm', 'Ngân sách học tập và thi chứng chỉ', 'Khám sức khỏe định kỳ', 'Du lịch công ty mỗi năm', 'Phụ cấp ăn trưa và gửi xe',
  'Được cấp máy tính và thiết bị làm việc', 'Có người hướng dẫn trong thời gian thử việc', 'Lộ trình thăng tiến rõ ràng', 'Giờ làm việc linh hoạt',
];

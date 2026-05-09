# 护班打卡

一个面向 4 位护理员和 1 位管理员的小型值班打卡系统。

## 启动

```bash
node server.js
```

默认地址：

```text
http://localhost:4180/
```

同一 Wi-Fi 下手机访问时，把 `localhost` 换成电脑的局域网 IP，例如：

```text
http://10.224.13.205:4180/
```

## 账号

```text
管理员：admin / 0000
护理员一：nurse01 / 1111
护理员二：nurse02 / 2222
护理员三：nurse03 / 3333
护理员四：nurse04 / 4444
```

## 数据

数据统一保存在服务器上的 `data.json`。四个人通过同一个服务器地址登录时，会看到同一份打卡、替班、还班和日历数据。

所有日期展示、日历归属和本月统计都按北京时间 `Asia/Shanghai` 计算。

## 公网部署

这个版本已经从浏览器本地存储升级为服务器统一存储。真正给中国国内不同地点的 4 个人使用时，需要把这个项目部署到一台公网可访问的服务器，并使用 HTTPS。

项目已经包含：

```text
Dockerfile
render.yaml
.dockerignore
.gitignore
```

### 推荐部署方式：Render

1. 把这个项目上传到 GitHub。
2. 打开 Render，选择 New Blueprint。
3. 连接这个 GitHub 仓库。
4. Render 会读取 `render.yaml` 自动创建 Web Service。
5. 部署完成后，会得到一个 `https://...onrender.com` 的公网地址。

`render.yaml` 已配置：

```text
DATA_FILE=/var/data/data.json
持久化磁盘：/var/data
```

这样打卡数据不会因为重新部署而丢失。

### Docker 部署

如果使用自己的云服务器：

```bash
docker build -t care-shift-clock .
docker run -p 4180:4180 -v care-shift-data:/var/data -e DATA_FILE=/var/data/data.json care-shift-clock
```

然后把域名或服务器公网 IP 指向这个服务，并配置 HTTPS。

### 环境变量

```text
PORT      服务端口，云平台通常会自动注入
HOST      默认 0.0.0.0
DATA_FILE 数据文件路径，公网部署建议放到持久化磁盘
```

FROM node:22-bookworm-slim

# Install native compilers and runtimes expected by serverCodeRunner.ts (/api/code/run)
RUN apt-get update \
  && apt-get install -y --no-install-recommends \
     gcc \
     g++ \
     libc6-dev \
     python3 \
  && rm -rf /var/lib/apt/lists/* \
  && test -x /usr/bin/gcc \
  && test -x /usr/bin/g++ \
  && test -x /usr/bin/python3 \
  && /usr/bin/gcc --version \
  && /usr/bin/g++ --version \
  && /usr/bin/python3 --version

WORKDIR /app

COPY package.json ./
RUN npm install --no-audit --no-fund

COPY . .
RUN npm run build

ENV NODE_ENV=production
ENV PORT=3000
EXPOSE 3000

CMD ["node", "server.ts"]

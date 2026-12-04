FROM golang:1.25-alpine AS build
WORKDIR /src
COPY . .
RUN CGO_ENABLED=0 go test ./... && CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /banddebugweb .
FROM alpine:3.22
RUN adduser -D -u 10001 app && mkdir /data && chown app:app /data
COPY --from=build /banddebugweb /usr/local/bin/banddebugweb
USER 10001:10001
ENV BD_ADDR=0.0.0.0:8080 BD_DATA_DIR=/data
EXPOSE 8080
VOLUME ["/data"]
ENTRYPOINT ["/usr/local/bin/banddebugweb"]

FROM golang:1.27-alpine AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/scoutr .

FROM alpine:3.20
RUN apk add --no-cache ca-certificates tzdata
WORKDIR /app
COPY --from=build /out/scoutr /app/scoutr
ENV PB_DATA_DIR=/pb_data
VOLUME /pb_data
EXPOSE 8090
ENTRYPOINT ["/app/scoutr"]
CMD ["serve", "--http=0.0.0.0:8090"]

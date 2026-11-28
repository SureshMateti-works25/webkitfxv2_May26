FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build
WORKDIR /src

COPY services/WebkitFx.Platform/WebkitFx.Platform.csproj services/WebkitFx.Platform/
COPY services/commerce-api/Commerce.Api/Commerce.Api.csproj services/commerce-api/Commerce.Api/
RUN dotnet restore services/commerce-api/Commerce.Api/Commerce.Api.csproj

COPY services/WebkitFx.Platform/ services/WebkitFx.Platform/
COPY services/commerce-api/Commerce.Api/ services/commerce-api/Commerce.Api/
RUN dotnet publish services/commerce-api/Commerce.Api/Commerce.Api.csproj -c Release -o /app/publish --no-restore

FROM mcr.microsoft.com/dotnet/aspnet:10.0 AS runtime
WORKDIR /app

ENV ASPNETCORE_ENVIRONMENT=Production
ENV PORT=8080

COPY --from=build /app/publish .
RUN mkdir -p /app/uploads/media /app/uploads/order-emails

EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD curl -fsS http://localhost:${PORT:-8080}/health || exit 1

ENTRYPOINT ["dotnet", "Commerce.Api.dll"]

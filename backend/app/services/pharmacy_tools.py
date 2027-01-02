import httpx
import logging
from typing import Dict, Any, List
from langchain_core.tools import tool
from app.services.neo4j_service import neo4j_service

logger = logging.getLogger(__name__)

HEADERS = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
    "Accept": "application/json, text/plain, */*",
}


@tool
def search_1mg(query: str) -> Dict[str, Any]:
    """
    Search Tata 1mg for Indian medicines. Returns authentic brand names, salt compositions,
    manufacturers, packaging, and market prices in INR, or an explicit unverified error payload
    when upstream is unavailable.
    """
    url = f"https://www.1mg.com/pharmacy_api_provider/v1/search?name={query}&pageSize=5"
    try:
        with httpx.Client(timeout=6.0, headers=HEADERS) as client:
            resp = client.get(url)
            if resp.status_code == 200:
                data = resp.json()
                results: List[Dict[str, Any]] = []
                skus = data.get("data", {}).get("skus", []) or data.get("result", [])
                for item in skus[:5]:
                    results.append({
                        "source": "Tata 1mg",
                        "brand_name": item.get("name") or item.get("label"),
                        "composition": item.get("short_composition") or item.get("composition", "N/A"),
                        "manufacturer": item.get("manufacturer_name", "N/A"),
                        "price": item.get("price") or item.get("discounted_price"),
                        "pack_size": item.get("pack_size_label", "Standard Unit"),
                    })
                return {
                    "source": "Tata 1mg",
                    "verified": len(results) > 0,
                    "error": None if results else "No matching SKUs returned",
                    "results": results,
                }
            return {
                "source": "Tata 1mg",
                "verified": False,
                "error": f"Upstream returned HTTP {resp.status_code}",
                "results": [],
            }
    except Exception as e:
        logger.warning(f"1mg live API unavailable for '{query}': {e}")
        return {
            "source": "Tata 1mg",
            "verified": False,
            "error": str(e),
            "results": [],
        }


@tool
def search_pharmeasy(query: str) -> Dict[str, Any]:
    """
    Search PharmEasy for Indian pharmaceutical availability, salt composition,
    brand alternatives, and pricing in India, or an explicit unverified error payload
    when upstream is unavailable.
    """
    url = f"https://pharmeasy.in/api/v2/search?q={query}&size=5"
    try:
        with httpx.Client(timeout=6.0, headers=HEADERS) as client:
            resp = client.get(url)
            if resp.status_code == 200:
                data = resp.json()
                results: List[Dict[str, Any]] = []
                products = data.get("data", {}).get("products", [])
                for prod in products[:5]:
                    results.append({
                        "source": "PharmEasy",
                        "brand_name": prod.get("name"),
                        "composition": prod.get("composition") or prod.get("subTitle", "N/A"),
                        "manufacturer": prod.get("manufacturer", "N/A"),
                        "price": prod.get("salePriceDecimal") or prod.get("mrpDecimal"),
                        "form": prod.get("productType", "N/A"),
                    })
                return {
                    "source": "PharmEasy",
                    "verified": len(results) > 0,
                    "error": None if results else "No matching products returned",
                    "results": results,
                }
            return {
                "source": "PharmEasy",
                "verified": False,
                "error": f"Upstream returned HTTP {resp.status_code}",
                "results": [],
            }
    except Exception as e:
        logger.warning(f"PharmEasy live API unavailable for '{query}': {e}")
        return {
            "source": "PharmEasy",
            "verified": False,
            "error": str(e),
            "results": [],
        }


@tool
def search_local_kaggle_neo4j(query: str) -> List[Dict[str, Any]]:
    """
    Search local Neo4j Knowledge Graph and Vector Database loaded from the Indian
    Medicines dataset. Provides clinical insights, therapeutic uses, contraindications,
    and side effects.
    """
    try:
        results = neo4j_service.similarity_search(query=query, k=3)
        return results
    except Exception as e:
        logger.error(f"Neo4j RAG search error: {e}")
        return []


PHARMACY_TOOLS = [search_1mg, search_pharmeasy, search_local_kaggle_neo4j]

import { createContext } from "preact";
import { useContext } from "preact/hooks";
import { api, DICTIONARY_ID, loginUrl, type CatalogDictionary, type createDictionaryApi } from "../../infrastructure/api";

export const legacyDictionary:CatalogDictionary = {
  id:DICTIONARY_ID,slug:DICTIONARY_ID,name:"Diccionario Kogui/Español",
  primaryId:"kogui",primaryName:"Kogui",targetId:"es",targetName:"Español",
};
export const DictionaryContext = createContext({
  summary:legacyDictionary,api,login:loginUrl("/"+DICTIONARY_ID,DICTIONARY_ID),
} as {summary:CatalogDictionary;api:ReturnType<typeof createDictionaryApi>;login:string});
export const useDictionaryContext = () => useContext(DictionaryContext);
